import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { eq, and } from 'drizzle-orm';

import { AuditEvents } from '../server/constants/auditEvents';
import { loadRateLimitConfig } from '../server/middleware/rateLimits';
import { parsePaginationParams } from '../server/security/requestValidation';
import { hashPasswordAsync } from '../server/security/passwords';
import {
  getDatePartsInTimeZone,
  zonedWallTimeToUtc,
} from '../src/utils/dashboardMetrics';
import type { SecurityContext } from '../src/types';

let appTempDir = '';
let httpServer: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let savedEnv: Record<string, string | undefined> = {};

let serverMod: typeof import('../server');
let clientMod: typeof import('../server/db/client');
let initMod: typeof import('../server/db/init');
let schemaMod: typeof import('../server/db/schema');
let dbReportsMod: typeof import('../server/db');
let exportJobMod: typeof import('../server/jobs/processors/exportLeads');
let importJobMod: typeof import('../server/jobs/processors/importLeads');
let tenantConfigMod: typeof import('../server/services/tenantConfigService');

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
): Promise<{ status: number; data: any; headers: Headers }> {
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
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  appTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-phase3-app-'));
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
  dbReportsMod = await import('../server/db');
  exportJobMod = await import('../server/jobs/processors/exportLeads');
  importJobMod = await import('../server/jobs/processors/importLeads');
  tenantConfigMod = await import('../server/services/tenantConfigService');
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

async function seedTenantOwner(tenantId: string, timezone = 'Asia/Kolkata') {
  const { db } = clientMod;
  const { tenants, users } = schemaMod;
  const ownerId = `u-owner-${randomUUID().slice(0, 8)}`;
  const email = `owner-${randomUUID().slice(0, 8)}@example.test`;
  const password = `P3-${randomBytes(8).toString('hex')}!`;
  const passwordHash = await hashPasswordAsync(password);

  await db.insert(tenants).values({
    id: tenantId,
    name: `Tenant ${tenantId}`,
    slug: tenantId,
    status: 'active',
    plan: 'pro',
    timezone,
    createdAt: new Date().toISOString(),
  } as any);

  await db.insert(users).values({
    id: ownerId,
    tenantId,
    name: 'Phase3 Owner',
    email,
    passwordHash,
    role: 'owner',
    isPlatformStaff: false,
    status: 'active',
  } as any);

  const actor: SecurityContext = {
    requestId: `req-${randomUUID()}`,
    ipAddress: '127.0.0.1',
    tenantId,
    actorUserId: ownerId,
    actorRole: 'owner',
    isPlatformStaff: false,
    impersonating: false,
  };

  return { tenantId, ownerId, email, password, actor };
}

test('Task 3A (pure): parsePaginationParams enforces strict bounds and integer syntax', () => {
  assert.deepEqual(parsePaginationParams({}, { defaultLimit: 200 }), { limit: 200, offset: 0 });
  assert.deepEqual(parsePaginationParams({ limit: '25', offset: '50' }, { defaultLimit: 200 }), {
    limit: 25,
    offset: 50,
  });

  for (const bad of [
    { limit: '0' },
    { limit: '501' },
    { limit: '-5' },
    { limit: '10.5' },
    { limit: 'abc' },
    { offset: '-1' },
    { offset: '100001' },
    { offset: '1.2' },
    { offset: 'xyz' },
  ]) {
    assert.throws(() => parsePaginationParams(bad, { defaultLimit: 200 }));
  }
});

test('Task 3A: /api/dashboard/summary retains older open/overdue tickets beyond 100 newer resolved tickets and preserves history/contacted overrides', async () => {
  const { db } = clientMod;
  const { leads, calls, messages, tickets } = schemaMod;
  const tenantId = `t-p3-dash-${randomUUID().slice(0, 8)}`;
  const seeded = await seedTenantOwner(tenantId, 'Asia/Kolkata');
  const { token } = await loginAs(seeded.email, seeded.password);

  // Older open overdue ticket + older open non-overdue ticket
  const now = Date.now();
  const oldTicketRows = [
    {
      id: `tk-open-overdue-${randomUUID().slice(0, 6)}`,
      tenantId,
      subject: 'Older Overdue Open Ticket',
      status: 'Open',
      priority: 'High',
      createdDate: new Date(now - 90 * 86400_000).toISOString(),
      slaDueTime: new Date(now - 2 * 86400_000).toISOString(),
      assignedRepId: seeded.ownerId,
    },
    {
      id: `tk-open-active-${randomUUID().slice(0, 6)}`,
      tenantId,
      subject: 'Older Active Open Ticket',
      status: 'Open',
      priority: 'Medium',
      createdDate: new Date(now - 80 * 86400_000).toISOString(),
      slaDueTime: new Date(now + 2 * 86400_000).toISOString(),
      assignedRepId: seeded.ownerId,
    },
  ];
  await db.insert(tickets).values(oldTicketRows as any);

  // 105 newer Resolved / Closed tickets that previously caused limit(100) to hide the 2 open tickets
  const resolvedRows = Array.from({ length: 105 }, (_, i) => ({
    id: `tk-closed-${i}-${randomUUID().slice(0, 4)}`,
    tenantId,
    subject: `Resolved Ticket ${i}`,
    status: i % 2 === 0 ? 'Resolved' : 'Closed',
    priority: 'Low',
    createdDate: new Date(now - (i + 1) * 60_000).toISOString(),
    slaDueTime: new Date(now + 86400_000).toISOString(),
    assignedRepId: seeded.ownerId,
  }));
  await db.insert(tickets).values(resolvedRows as any);

  // Seed 2 'New' leads: one contacted via a call BEFORE previousStartIso, one uncontacted
  const contactedLeadId = `ld-contacted-${randomUUID().slice(0, 6)}`;
  const uncontactedLeadId = `ld-uncontacted-${randomUUID().slice(0, 6)}`;
  await db.insert(leads).values([
    {
      id: contactedLeadId,
      tenantId,
      name: 'Old Contacted New Lead',
      phone: '+919900001001',
      source: 'Website',
      stage: 'New',
      assignedRepId: seeded.ownerId,
      assignedRepName: 'Phase3 Owner',
      createdDate: new Date(now - 2 * 86400_000).toISOString(),
      updatedAt: new Date(now - 2 * 86400_000).toISOString(),
      version: 1,
      value: 10000,
    },
    {
      id: uncontactedLeadId,
      tenantId,
      name: 'Truly Uncontacted New Lead',
      phone: '+919900001002',
      source: 'Website',
      stage: 'New',
      assignedRepId: seeded.ownerId,
      assignedRepName: 'Phase3 Owner',
      createdDate: new Date(now - 2 * 86400_000).toISOString(),
      updatedAt: new Date(now - 2 * 86400_000).toISOString(),
      version: 1,
      value: 20000,
    },
  ] as any);

  // Historical call & outbound message far before previousStartIso (1 year ago)
  const oldIso = new Date(now - 365 * 86400_000).toISOString();
  await db.insert(calls).values({
    id: `cl-old-${randomUUID().slice(0, 6)}`,
    tenantId,
    leadId: contactedLeadId,
    repId: seeded.ownerId,
    timestamp: oldIso,
    duration: 45,
    outcome: 'Connected',
    notes: 'Historical call',
  } as any);
  await db.insert(messages).values({
    id: `msg-old-${randomUUID().slice(0, 6)}`,
    tenantId,
    leadId: contactedLeadId,
    repId: seeded.ownerId,
    direction: 'outbound',
    channel: 'whatsapp',
    text: 'Historical outreach',
    timestamp: oldIso,
    deliveryStatus: 'Delivered',
  } as any);

  const res = await apiJson('/api/dashboard/summary?period=this_month', { token });
  assert.equal(res.status, 200);
  const summary = res.data;

  // Tickets must not be truncated by 105 newer resolved/closed tickets
  assert.equal(summary.snapshots.tickets.openCount, 2);
  assert.equal(summary.snapshots.tickets.activeTotal, 2);
  assert.equal(summary.snapshots.tickets.slaBreachedCount, 1);

  // Only the truly uncontacted New lead should count in newAwaitingFirstContactCount
  assert.equal(summary.snapshots.newAwaitingFirstContactCount, 1);

  // Old call/message outside [previousStartIso, endIso] must still supply earliestCallMs / earliestMsgMs
  assert.notEqual(summary.periodMetrics.callsCompleted.comparison.status, 'insufficient_history');
  assert.notEqual(summary.periodMetrics.messagesTotal.comparison.status, 'insufficient_history');
});

test('Task 3A: list endpoints support bounded limit/offset pagination with X-Total-Count and reject invalid params', async () => {
  const { db } = clientMod;
  const { leads, calls, messages, tickets, users } = schemaMod;
  const tenantId = `t-p3-page-${randomUUID().slice(0, 8)}`;
  const seeded = await seedTenantOwner(tenantId, 'Asia/Kolkata');
  const { token } = await loginAs(seeded.email, seeded.password);

  const baseMs = Date.now() - 3600_000;
  // Seed 4 additional users (5 total including owner)
  const pwHash = await hashPasswordAsync(`Tmp-${randomBytes(6).toString('hex')}!`);
  await db.insert(users).values(
    Array.from({ length: 4 }, (_, i) => ({
      id: `u-pg-${i}-${randomUUID().slice(0, 4)}`,
      tenantId,
      name: `Page User ${i}`,
      email: `pg-user-${i}-${randomUUID().slice(0, 5)}@example.test`,
      passwordHash: pwHash,
      role: 'telecaller',
      isPlatformStaff: false,
      status: 'active',
    })) as any
  );

  // Seed 5 leads with identical timestamp to verify deterministic tie-breaker ordering
  const sameTs = new Date(baseMs).toISOString();
  const leadIds = Array.from({ length: 5 }, (_, i) => `ld-pg-${i}`);
  await db.insert(leads).values(
    leadIds.map((id, i) => ({
      id,
      tenantId,
      name: `Page Lead ${i}`,
      phone: `+91990001000${i}`,
      source: 'Website',
      stage: 'New',
      assignedRepId: seeded.ownerId,
      assignedRepName: 'Phase3 Owner',
      createdDate: sameTs,
      updatedAt: sameTs,
      version: 1,
      value: 1000 * (i + 1),
    })) as any
  );

  // Seed 5 calls, 5 messages, 5 tickets
  await db.insert(calls).values(
    leadIds.map((leadId, i) => ({
      id: `cl-pg-${i}`,
      tenantId,
      leadId,
      repId: seeded.ownerId,
      timestamp: sameTs,
      duration: 10 + i,
      outcome: 'Connected',
      notes: `Note ${i}`,
    })) as any
  );
  await db.insert(messages).values(
    leadIds.map((leadId, i) => ({
      id: `msg-pg-${i}`,
      tenantId,
      leadId,
      repId: seeded.ownerId,
      direction: 'outbound',
      channel: 'whatsapp',
      text: `Msg ${i}`,
      timestamp: sameTs,
      deliveryStatus: 'Delivered',
    })) as any
  );
  await db.insert(tickets).values(
    Array.from({ length: 5 }, (_, i) => ({
      id: `tk-pg-${i}`,
      tenantId,
      subject: `Ticket ${i}`,
      status: 'Open',
      priority: 'Low',
      createdDate: sameTs,
      slaDueTime: new Date(baseMs + 3600_000).toISOString(),
      assignedRepId: seeded.ownerId,
    })) as any
  );

  for (const endpoint of ['/api/leads', '/api/calls', '/api/messages', '/api/tickets', '/api/users']) {
    const p1 = await apiJson(`${endpoint}?limit=2&offset=0`, { token });
    const p2 = await apiJson(`${endpoint}?limit=2&offset=2`, { token });
    const p3 = await apiJson(`${endpoint}?limit=2&offset=4`, { token });
    assert.equal(p1.status, 200, `${endpoint} p1`);
    assert.equal(p2.status, 200, `${endpoint} p2`);
    assert.equal(p3.status, 200, `${endpoint} p3`);

    assert.equal(p1.headers.get('x-total-count'), '5', `${endpoint} X-Total-Count`);
    assert.equal(p1.headers.get('x-limit'), '2');
    assert.equal(p1.headers.get('x-offset'), '0');
    assert.equal(p1.headers.get('x-has-more'), 'true');
    assert.equal(p3.headers.get('x-has-more'), 'false');

    const ids = [...p1.data, ...p2.data, ...p3.data].map((r: any) => r.id);
    assert.equal(ids.length, 5, `${endpoint} total paged rows`);
    assert.equal(new Set(ids).size, 5, `${endpoint} zero duplicate/skip across pages`);

    // Validation failures
    assert.equal((await apiJson(`${endpoint}?limit=0`, { token })).status, 400);
    assert.equal((await apiJson(`${endpoint}?limit=501`, { token })).status, 400);
    assert.equal((await apiJson(`${endpoint}?offset=-1`, { token })).status, 400);
    assert.equal((await apiJson(`${endpoint}?limit=abc`, { token })).status, 400);
    assert.equal((await apiJson(`${endpoint}?unknownKey=1`, { token })).status, 400);
  }
});

test('Task 3B: AuditEvents constants resolve cleanly and exportLeads logs DATA_EXPORT_ELIGIBILITY_CHECKED instead of DATA_EXPORT_COMPLETED', async () => {
  assert.equal(AuditEvents.CSV_BULK_IMPORT_QUEUED, 'CSV_BULK_IMPORT_QUEUED');
  assert.equal(AuditEvents.BULK_LEAD_UPDATE_QUEUED, 'BULK_LEAD_UPDATE_QUEUED');
  assert.equal(AuditEvents.COMPLIANCE_VIOLATION, 'COMPLIANCE_VIOLATION');
  assert.equal(AuditEvents.DATA_EXPORT_ELIGIBILITY_CHECKED, 'DATA_EXPORT_ELIGIBILITY_CHECKED');

  const { db } = clientMod;
  const { auditLogs, leads } = schemaMod;
  const tenantId = `t-p3-audit-${randomUUID().slice(0, 8)}`;
  const seeded = await seedTenantOwner(tenantId, 'Asia/Kolkata');

  const leadId = `ld-exp-${randomUUID().slice(0, 6)}`;
  await db.insert(leads).values({
    id: leadId,
    tenantId,
    name: 'Export Audit Lead',
    phone: '+919900020001',
    source: 'Website',
    stage: 'New',
    assignedRepId: seeded.ownerId,
    assignedRepName: 'Phase3 Owner',
    createdDate: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
    value: 5000,
  } as any);

  const jobId = `job-exp-${randomUUID().slice(0, 8)}`;
  const result = await exportJobMod.processExportLeads({
    data: {
      jobId,
      tenantId,
      format: 'csv',
      securityContext: seeded.actor,
    },
  } as any);
  assert.equal(result.deliverySupported, false);
  assert.equal(result.count, 1);

  const logs = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.tenantId, tenantId));

  assert.ok(
    logs.some((l) => l.eventType === AuditEvents.DATA_EXPORT_ELIGIBILITY_CHECKED),
    'Expected DATA_EXPORT_ELIGIBILITY_CHECKED audit event'
  );
  assert.equal(
    logs.some((l) => l.eventType === AuditEvents.DATA_EXPORT_COMPLETED),
    false,
    'Must NOT falsely emit DATA_EXPORT_COMPLETED when deliverySupported is false'
  );

  // Verify POST /api/calls with PII notes emits COMPLIANCE_VIOLATION (never UNKNOWN_EVENT)
  const { token } = await loginAs(seeded.email, seeded.password);
  const callRes = await apiJson('/api/calls', {
    method: 'POST',
    token,
    body: {
      leadId,
      outcome: 'Connected',
      duration: 20,
      timestamp: '2026-12-18T06:00:00.000Z', // 11:30 IST (outside quiet hours)
      notes: 'Synthetic test: customer mentioned credit card number',
    },
  });
  assert.equal(callRes.status, 200, JSON.stringify(callRes.data));
  const afterCallLogs = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.tenantId, tenantId));
  assert.ok(
    afterCallLogs.some((l) => l.eventType === AuditEvents.COMPLIANCE_VIOLATION),
    'Expected COMPLIANCE_VIOLATION audit event for PII in call notes'
  );
  assert.equal(
    afterCallLogs.some((l) => l.eventType === AuditEvents.UNKNOWN_EVENT),
    false,
    'Known server action must not fall through to UNKNOWN_EVENT'
  );
});

test('Task 3C: calculateReports filters WhatsApp delivery rate (null when empty), uses tenant timezone, and honors Won/Lost/Disbursed/Rejected stage categories', async () => {
  const { db } = clientMod;
  const { leads, calls, messages, users } = schemaMod;
  const tenantId = `t-p3-rep-${randomUUID().slice(0, 8)}`;
  const tz = 'Asia/Kolkata';
  const seeded = await seedTenantOwner(tenantId, tz);

  // Empty/DENY scope returns null delivery rate
  const denied = await dbReportsMod.calculateReports(tenantId, 'DENY', seeded.actor);
  assert.equal(denied.whatsappDeliveryRate, null);

  // Configure pipeline stages including Disbursed (won) and Rejected (lost)
  await tenantConfigMod.tenantConfigService.savePipelineStages(tenantId, [
    { id: 'New', title: 'New', order: 1, color: 'text-sky-700', dotBg: 'bg-sky-600' },
    { id: 'Follow-up', title: 'Follow-up', order: 2, color: 'text-amber-700', dotBg: 'bg-amber-600' },
    { id: 'Disbursed', title: 'Disbursed', order: 3, color: 'text-emerald-700', dotBg: 'bg-emerald-600' },
    { id: 'Closed Won', title: 'Closed Won', order: 4, color: 'text-emerald-700', dotBg: 'bg-emerald-600' },
    { id: 'Rejected', title: 'Rejected', order: 5, color: 'text-rose-700', dotBg: 'bg-rose-600' },
    { id: 'Closed Lost', title: 'Closed Lost', order: 6, color: 'text-slate-700', dotBg: 'bg-slate-600' },
  ], seeded.actor);

  const repId = `u-rep-${randomUUID().slice(0, 6)}`;
  await db.insert(users).values({
    id: repId,
    tenantId,
    name: 'Report Rep',
    email: `rep-${randomUUID().slice(0, 6)}@example.test`,
    passwordHash: await hashPasswordAsync(`Tmp-${randomBytes(6).toString('hex')}!`),
    role: 'telecaller',
    isPlatformStaff: false,
    status: 'active',
  } as any);

  const nowDate = new Date();
  const todayParts = getDatePartsInTimeZone(nowDate, tz);
  const istMidnightUtc = zonedWallTimeToUtc(todayParts.year, todayParts.month, todayParts.day, 0, 0, 0, 0, tz);
  const oneMinBeforeIstMidnight = new Date(istMidnightUtc.getTime() - 60_000);
  // 04:30 UTC == 10:00 IST (tests tenant timezone hour bucketing independently of OS TZ)
  const tenAmIstYesterday = zonedWallTimeToUtc(todayParts.year, todayParts.month, todayParts.day - 1, 10, 0, 0, 0, tz);
  const safeYesterdayTenAmIst = new Date(
    Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day - 1, 4, 30, 0, 0)
  );
  const todayHalfPastMidnightIst = new Date(istMidnightUtc.getTime() + 30 * 60_000);
  const todayStartIso = todayHalfPastMidnightIst.getTime() <= nowDate.getTime()
    ? todayHalfPastMidnightIst.toISOString()
    : nowDate.toISOString();

  await db.insert(leads).values([
    {
      id: 'ld-r-1', tenantId, name: 'Disbursed Lead', phone: '+919900030001',
      source: 'Website', stage: 'Disbursed', assignedRepId: repId, assignedRepName: 'Report Rep',
      createdDate: nowDate.toISOString(), updatedAt: nowDate.toISOString(),
      callbackReminder: safeYesterdayTenAmIst.toISOString(), version: 1, value: 1000,
    },
    {
      id: 'ld-r-2', tenantId, name: 'Closed Won Lead', phone: '+919900030002',
      source: 'Website', stage: 'Closed Won', assignedRepId: repId, assignedRepName: 'Report Rep',
      createdDate: nowDate.toISOString(), updatedAt: nowDate.toISOString(),
      version: 1, value: 2000,
    },
    {
      id: 'ld-r-3', tenantId, name: 'Rejected Lead', phone: '+919900030003',
      source: 'Website', stage: 'Rejected', assignedRepId: repId, assignedRepName: 'Report Rep',
      createdDate: nowDate.toISOString(), updatedAt: nowDate.toISOString(),
      callbackReminder: safeYesterdayTenAmIst.toISOString(), version: 1, value: 3000,
    },
    {
      id: 'ld-r-4', tenantId, name: 'Closed Lost Lead', phone: '+919900030004',
      source: 'Website', stage: 'Closed Lost', assignedRepId: repId, assignedRepName: 'Report Rep',
      createdDate: nowDate.toISOString(), updatedAt: nowDate.toISOString(),
      version: 1, value: 4000,
    },
    {
      id: 'ld-r-5', tenantId, name: 'Active Missed Followup', phone: '+919900030005',
      source: 'Website', stage: 'Follow-up', assignedRepId: repId, assignedRepName: 'Report Rep',
      createdDate: nowDate.toISOString(), updatedAt: nowDate.toISOString(),
      callbackReminder: safeYesterdayTenAmIst.toISOString(), version: 1, value: 5000,
    },
  ] as any);

  // Only SMS messages first -> whatsappDeliveryRate must be null (NOT 99 or 100)
  await db.insert(messages).values([
    {
      id: 'msg-sms-1', tenantId, leadId: 'ld-r-1', repId, direction: 'outbound',
      channel: 'sms', text: 'SMS 1', timestamp: nowDate.toISOString(), deliveryStatus: 'Failed',
    },
    {
      id: 'msg-sms-2', tenantId, leadId: 'ld-r-2', repId, direction: 'outbound',
      channel: 'sms', text: 'SMS 2', timestamp: nowDate.toISOString(), deliveryStatus: 'Delivered',
    },
  ] as any);

  const reportSmsOnly = await dbReportsMod.calculateReports(tenantId, 'COMPANY', seeded.actor);
  assert.equal(reportSmsOnly.whatsappDeliveryRate, null);

  // Now add 2 outbound WhatsApp messages (1 Delivered, 1 Queued) -> rate must be 50% (SMS excluded!)
  await db.insert(messages).values([
    {
      id: 'msg-wa-1', tenantId, leadId: 'ld-r-1', repId, direction: 'outbound',
      channel: 'whatsapp', text: 'WA 1', timestamp: nowDate.toISOString(), deliveryStatus: 'Delivered',
    },
    {
      id: 'msg-wa-2', tenantId, leadId: 'ld-r-2', repId, direction: 'outbound',
      channel: 'whatsapp', text: 'WA 2', timestamp: nowDate.toISOString(), deliveryStatus: 'Queued',
    },
  ] as any);

  // Seed calls: one before IST midnight (within rolling 24h if early in IST day, but NEVER today in IST!),
  // one at 04:30 UTC (10:00 IST), one strictly today in IST.
  await db.insert(calls).values([
    {
      id: 'cl-before-ist-midnight', tenantId, leadId: 'ld-r-1', repId,
      timestamp: oneMinBeforeIstMidnight.toISOString(), duration: 60, outcome: 'Connected', notes: 'Before IST midnight',
    },
    {
      id: 'cl-10am-ist', tenantId, leadId: 'ld-r-2', repId,
      timestamp: safeYesterdayTenAmIst.toISOString(), duration: 120, outcome: 'Converted', notes: '10 AM IST',
    },
    {
      id: 'cl-today-ist', tenantId, leadId: 'ld-r-5', repId,
      timestamp: todayStartIso, duration: 30, outcome: 'Follow-up', notes: 'Today IST',
    },
  ] as any);

  const report = await dbReportsMod.calculateReports(tenantId, 'COMPANY', seeded.actor);
  assert.equal(report.whatsappDeliveryRate, 50);
  assert.equal(report.leadsWon, 2);
  assert.equal(report.leadsLost, 2);
  assert.equal(report.conversionRate, 40);
  assert.equal(report.callsMadeToday, 1, 'Only call on or after 00:00 IST should count in callsMadeToday');

  const repRow = report.repLeaderboard.find((r) => r.repId === repId);
  assert.ok(repRow);
  assert.equal(repRow!.conversions, 2);

  // 04:30 UTC == 10:00 IST -> hour 10 bucket must have the call AND only the active missed follow-up (not Disbursed/Rejected)
  const hour10 = report.hourlyCallActivity.find((h) => h.hour === 10);
  assert.ok(hour10);
  assert.ok(hour10!.calls >= 1);
  assert.equal(hour10!.missedFollowUps, 1, 'Only active Follow-up lead should count as missed follow-up');
  assert.equal(report.leadsOverTime.length, 7);
});

test('Task 3D: processImportLeads detects normalized phone duplicates without cross-tenant collision or full-tenant scan', async () => {
  const { db } = clientMod;
  const { leads } = schemaMod;
  const tenantA = `t-p3-imp-a-${randomUUID().slice(0, 8)}`;
  const tenantB = `t-p3-imp-b-${randomUUID().slice(0, 8)}`;
  const ownerA = await seedTenantOwner(tenantA, 'Asia/Kolkata');
  const ownerB = await seedTenantOwner(tenantB, 'Asia/Kolkata');

  const nowIso = new Date().toISOString();
  await db.insert(leads).values([
    {
      id: `ld-a-1`, tenantId: tenantA, name: 'Existing Plus 91', phone: '+91 98765-43210',
      source: 'Manual', stage: 'New', assignedRepId: ownerA.ownerId, assignedRepName: 'Phase3 Owner',
      createdDate: nowIso, updatedAt: nowIso, version: 1, value: 0,
    },
    {
      id: `ld-a-2`, tenantId: tenantA, name: 'Existing Ten Digit', phone: '98765 11111',
      source: 'Manual', stage: 'New', assignedRepId: ownerA.ownerId, assignedRepName: 'Phase3 Owner',
      createdDate: nowIso, updatedAt: nowIso, version: 1, value: 0,
    },
    {
      id: `ld-a-3`, tenantId: tenantA, name: 'Existing Leading Zero', phone: '09876-22222',
      source: 'Manual', stage: 'New', assignedRepId: ownerA.ownerId, assignedRepName: 'Phase3 Owner',
      createdDate: nowIso, updatedAt: nowIso, version: 1, value: 0,
    },
    {
      id: `ld-b-1`, tenantId: tenantB, name: 'Other Tenant Lead', phone: '+91 88888-77777',
      source: 'Manual', stage: 'New', assignedRepId: ownerB.ownerId, assignedRepName: 'Other Rep',
      createdDate: nowIso, updatedAt: nowIso, version: 1, value: 0,
    },
  ] as any);

  const res = await importJobMod.processImportLeads({
    data: {
      jobId: `job-imp-${randomUUID().slice(0, 8)}`,
      tenantId: tenantA,
      securityContext: ownerA.actor,
      leads: [
        { name: 'Dup Plus91', phone: '+919876543210' },
        { name: 'Dup TenDigit', phone: '98765-11111' },
        { name: 'Dup LeadingZero', phone: '09876 22222' },
        { name: 'Distinct Without Plus91', phone: '9876543210' },
        { name: 'Same As Tenant B', phone: '+91 88888-77777' },
      ],
    },
  } as any);

  assert.equal(res.skippedCount, 3, 'Should skip the 3 formatting-variant duplicates inside tenant A');
  assert.equal(res.importedCount, 2, 'Should import distinct non-+91 variant and cross-tenant phone');
  assert.equal(res.failedCount, 0);

  const tenantALeads = await db
    .select({ phone: leads.phone })
    .from(leads)
    .where(and(eq(leads.tenantId, tenantA)));
  assert.equal(tenantALeads.length, 5);
});
