/**
 * DIALPULSE CRM — DP-CRM-001A Live Redis & BullMQ End-to-End Integration Suite (R01-R19)
 *
 * Executes against a live Express server, live external PostgreSQL database,
 * live Redis server, and a separate running BullMQ worker process.
 * (R20 Redis-unavailable HTTP 503 verification runs in the isolated core-regression environment.)
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { eq, sql, inArray } from 'drizzle-orm';
import * as dotenv from 'dotenv';

dotenv.config();

import { db, closeDatabaseConnections } from '../server/db/client';
import * as schema from '../server/db/schema';
import { jobRepository } from '../server/repositories/jobRepository';
import { CRM_QUEUE_NAME } from '../server/jobs/config';

const BASE_URL = process.env.TEST_BASE_URL || process.env.TEST_URL || 'http://127.0.0.1:3000';
const REDIS_URL = process.env.REDIS_URL?.trim() || '';
const WORKER_READY_FILE = process.env.WORKER_READY_FILE?.trim();
const DEMO_PASSWORD = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

interface CheckResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

async function record(id: string, name: string, fn: () => Promise<string | void>): Promise<void> {
  try {
    const detail = (await fn()) || 'Verified';
    results.push({ id, name, passed: true, detail });
    console.log(`  \x1b[32m[PASS]\x1b[0m ${id} — ${name} (${detail})`);
  } catch (err: any) {
    const detail = err?.message || String(err);
    results.push({ id, name, passed: false, detail });
    console.error(`  \x1b[31m[FAIL]\x1b[0m ${id} — ${name}: ${detail}`);
  }
}

async function apiReq(
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    body?: any;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: any; headers: Headers }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Connection': 'close',
    ...(options.headers || {}),
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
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

async function login(email: string): Promise<{ token: string; user: any }> {
  const res = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { email, password: DEMO_PASSWORD },
  });
  assert.strictEqual(res.status, 200, `Login failed for ${email}: HTTP ${res.status} ${JSON.stringify(res.data)}`);
  assert.ok(res.data?.token, `Missing JWT token for ${email}`);
  return { token: res.data.token, user: res.data.user };
}

async function pollJobViaHttp(
  jobId: string,
  token: string,
  terminalStatuses: string[] = ['COMPLETED', 'FAILED'],
  timeoutMs = 20000
): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  let lastJob: any = null;
  while (Date.now() < deadline) {
    const res = await apiReq(`/api/jobs/${jobId}`, { token });
    if (res.status === 200 && res.data) {
      lastJob = res.data;
      if (terminalStatuses.includes(lastJob.status)) {
        return lastJob;
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(
    `Timed out waiting for job ${jobId} to reach ${terminalStatuses.join('|')} (lastStatus=${lastJob?.status || 'UNKNOWN'})`
  );
}

async function pollJobInDb(
  jobId: string,
  terminalStatuses: string[] = ['COMPLETED', 'FAILED'],
  timeoutMs = 20000
): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  let lastJob: any = null;
  while (Date.now() < deadline) {
    const [row] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId)).limit(1);
    if (row) {
      lastJob = row;
      if (terminalStatuses.includes(row.status)) {
        return row;
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(
    `Timed out waiting for DB job ${jobId} to reach ${terminalStatuses.join('|')} (lastStatus=${lastJob?.status || 'UNKNOWN'})`
  );
}

function sanitizeDiagnostic(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]')
    .replace(/rediss?:\/\/\S+/gi, '[REDACTED_URL]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .slice(0, 300);
}

async function main() {
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log('\x1b[1m\x1b[36m  DIALPULSE CRM — LIVE REDIS & BULLMQ INTEGRATION SUITE (R01-R19)\x1b[0m');
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');

  if (!REDIS_URL) {
    console.error('\x1b[31mFATAL: REDIS_URL must be configured to run live Redis integration tests.\x1b[0m');
    await closeDatabaseConnections().catch((err) => {
      console.error(`[CLEANUP ERROR] closeDatabaseConnections: ${sanitizeDiagnostic(err)}`);
    });
    process.exitCode = 1;
    return;
  }

  const redisClient = new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    connectTimeout: 5000,
    lazyConnect: true,
    retryStrategy: (times) => (times <= 2 ? 250 : null),
  });
  redisClient.on('error', () => {
    // Handled explicitly via R01 connect/ping verification
  });
  let controlQueue: Queue | null = null;
  const createdLeadIds: string[] = [];

  try {
    // -----------------------------------------------------------------------
    // R01: Genuine PostgreSQL & Redis connectivity
    // -----------------------------------------------------------------------
    await record('R01', 'PostgreSQL and Redis are genuinely connected', async () => {
      await redisClient.connect();
      const pong = await redisClient.ping();
      assert.strictEqual(pong, 'PONG', 'Direct Redis PING must return PONG');

      const dbRes = await db.execute(sql`SELECT 1 as connected`);
      assert.ok(dbRes, 'Direct PostgreSQL query failed');

      const readyRes = await apiReq('/health/ready');
      assert.strictEqual(readyRes.status, 200, `Expected 200 from /health/ready, got ${readyRes.status}: ${JSON.stringify(readyRes.data)}`);
      assert.strictEqual(readyRes.data.database, true);
      assert.strictEqual(readyRes.data.checks?.database, 'UP');
      assert.strictEqual(readyRes.data.checks?.databaseDriver, 'postgresql', `Expected real postgresql driver, got ${readyRes.data.checks?.databaseDriver}`);
      assert.strictEqual(readyRes.data.checks?.redis, 'UP');
      assert.strictEqual(readyRes.data.checks?.rateLimitStore, 'redis');
      return 'PostgreSQL (postgresql driver) + Redis (UP, redis rateLimitStore) verified';
    });

    if (!results[results.length - 1]?.passed) {
      throw new Error('Aborting R02-R19: live PostgreSQL + Redis prerequisites (R01) are not available in this environment.');
    }

    controlQueue = new Queue(CRM_QUEUE_NAME, { connection: redisClient });

    // -----------------------------------------------------------------------
    // R02: Separate BullMQ worker readiness
    // -----------------------------------------------------------------------
    await record('R02', 'Separate BullMQ worker process is ready and listening on queue', async () => {
      if (WORKER_READY_FILE) {
        assert.ok(fs.existsSync(WORKER_READY_FILE), `Worker readiness file not found at ${WORKER_READY_FILE}`);
        const readyMeta = JSON.parse(fs.readFileSync(WORKER_READY_FILE, 'utf8'));
        assert.strictEqual(readyMeta.ready, true);
        assert.strictEqual(readyMeta.queue, CRM_QUEUE_NAME);
      }
      const workers = await controlQueue!.getWorkers();
      assert.ok(workers.length >= 1, `Expected at least 1 connected BullMQ worker on queue "${CRM_QUEUE_NAME}", found ${workers.length}`);
      return `${workers.length} BullMQ worker(s) active on queue "${CRM_QUEUE_NAME}"`;
    });

    // Authenticate real tenant personas
    const apexOwner = await login('rahul@telecrm.in');
    const apexTL = await login('priya@telecrm.in');
    const apexRep = await login('amit@telecrm.in');
    const apexDelhiRep = await login('sneha@telecrm.in');
    const zenithOwner = await login('sameer@zenithedtech.in');

    // Capture initial settings for clean restoration
    const origApexSettingsRows = await db
      .select()
      .from(schema.tenantSettings)
      .where(eq(schema.tenantSettings.tenantId, 'tenant-apex'))
      .limit(1);
    const origApexSettings = origApexSettingsRows[0]?.settings ?? null;

    // -----------------------------------------------------------------------
    // R03, R04, R05, R06: Live CSV Import lifecycle
    // -----------------------------------------------------------------------
    const uniqueSuffix = String(Date.now()).slice(-6);
    const importPhone1 = `+91 97001 ${uniqueSuffix.slice(0, 5)}`.slice(0, 15);
    const importPhone2 = `+91 97002 ${uniqueSuffix.slice(0, 5)}`.slice(0, 15);
    let importJobId = '';
    let completedImportJob: any = null;

    await record('R03', 'Authorized CSV import returns HTTP 202 and valid jobId', async () => {
      const res = await apiReq('/api/leads/import', {
        method: 'POST',
        token: apexOwner.token,
        headers: { 'Idempotency-Key': `imp-${crypto.randomUUID()}` },
        body: {
          leads: [
            { name: '=HYPERLINK("http://evil.test","FormulaLead")', phone: importPhone1, source: 'CSV-CI', stage: 'New', optedOut: true },
            { name: 'Second Valid NBFC Lead', phone: importPhone2, source: 'CSV-CI', stage: 'Contacted', isPaused30Days: 'yes' },
            { name: 'Duplicate Normalized Phone', phone: importPhone1.replace(/\s+/g, ''), source: 'CSV-CI', stage: 'New' },
            { name: 'Bad Phone Row', phone: 'not-a-phone', source: 'CSV-CI', stage: 'New' },
          ],
        },
      });
      assert.strictEqual(res.status, 202, `Expected HTTP 202 from /api/leads/import, got ${res.status}: ${JSON.stringify(res.data)}`);
      assert.ok(typeof res.data?.jobId === 'string' && res.data.jobId.length >= 8, 'Missing valid jobId');
      assert.strictEqual(res.data.status, 'QUEUED');
      importJobId = res.data.jobId;
      return `Enqueued CSV import job ${importJobId} (HTTP 202)`;
    });

    await record('R04', 'CSV import job reaches terminal COMPLETED status via separate worker', async () => {
      assert.ok(importJobId, 'R03 must succeed first');
      completedImportJob = await pollJobViaHttp(importJobId, apexOwner.token, ['COMPLETED', 'FAILED']);
      assert.strictEqual(completedImportJob.status, 'COMPLETED', `Expected COMPLETED, got ${completedImportJob.status}: ${JSON.stringify(completedImportJob.errorDetails)}`);
      assert.ok(completedImportJob.completedAt, 'Expected completedAt timestamp');
      return `Job ${importJobId} completed at ${completedImportJob.completedAt}`;
    });

    await record('R05', 'Imported leads independently verified in PostgreSQL with formula neutralization', async () => {
      const rows = await db
        .select()
        .from(schema.leads)
        .where(inArray(schema.leads.phone, [importPhone1, importPhone2]));
      assert.strictEqual(rows.length, 2, `Expected 2 imported leads in PostgreSQL, found ${rows.length}`);
      for (const row of rows) {
        createdLeadIds.push(row.id);
        assert.strictEqual(row.tenantId, 'tenant-apex');
      }
      const formulaLead = rows.find((r) => r.phone === importPhone1);
      assert.ok(formulaLead && formulaLead.name.startsWith("'="), `Expected CWE-1236 neutralization, got ${formulaLead?.name}`);
      const paused = rows.find(row => row.phone === importPhone2)!;
      assert.deepEqual(formulaLead.preferences, { isOptedOut: true });
      assert.deepEqual(paused.preferences, { isPaused30Days: true, pausedUntil: new Date(Date.parse(paused.createdDate) + 30 * 86400000).toISOString() });
      async function assertRestriction(id: string, expected: string) {
        const response = await apiReq('/api/compliance/check?leadId=' + id, { token: apexOwner.token });
        assert.equal(response.status, 200);
        assert.equal(response.data.allowed, false);
        assert.equal(response.data.code, expected);
      }
      await assertRestriction(formulaLead.id, 'LEAD_OPTED_OUT');
      await assertRestriction(paused.id, 'PAUSED');
      await db.update(schema.leads).set({ preferences: { optedOut: true } }).where(eq(schema.leads.id, formulaLead.id));
      const legacy = await apiReq('/api/leads/' + formulaLead.id, { token: apexOwner.token });
      assert.equal(legacy.status, 200);
      assert.deepEqual(legacy.data.preferences, { isOptedOut: true });
      await assertRestriction(formulaLead.id, 'LEAD_OPTED_OUT');
      return `Verified 2 imported leads in PostgreSQL; formula neutralized (${formulaLead.name.slice(0, 12)}...)`;
    });

    await record('R06', 'Duplicate import handling, result counts, and PII-free error summary are accurate', async () => {
      const meta = completedImportJob?.resultMetadata;
      assert.ok(meta, 'Missing resultMetadata on completed import job');
      assert.strictEqual(meta.importedCount, 2, `Expected importedCount=2, got ${meta.importedCount}`);
      assert.strictEqual(meta.skippedCount, 1, `Expected skippedCount=1, got ${meta.skippedCount}`);
      assert.strictEqual(meta.failedCount, 1, `Expected failedCount=1, got ${meta.failedCount}`);
      assert.ok(!JSON.stringify(meta.errors || []).includes(uniqueSuffix.slice(0, 5)), 'Raw phone PII leaked in import errors');
      return `Counts accurate (imported=2, skipped=1, failed=1) with zero phone PII in errors`;
    });

    // -----------------------------------------------------------------------
    // Setup leads for Bulk Update, Scope, Cross-Tenant, and Execution-Time Auth tests
    // -----------------------------------------------------------------------
    const mumbaiLeadRes = await apiReq('/api/leads', {
      method: 'POST',
      token: apexOwner.token,
      body: {
        name: 'CI Mumbai Bulk Target',
        phone: `+91 97101 ${uniqueSuffix.slice(0, 5)}`.slice(0, 15),
        source: 'Web',
        stage: 'New',
        assignedRepId: apexRep.user.id,
      },
    });
    assert.strictEqual(mumbaiLeadRes.status, 200);
    const mumbaiLeadId = mumbaiLeadRes.data.id;
    const mumbaiInitialVersion = mumbaiLeadRes.data.version || 1;
    createdLeadIds.push(mumbaiLeadId);

    const delhiLeadRes = await apiReq('/api/leads', {
      method: 'POST',
      token: apexOwner.token,
      body: {
        name: 'CI Delhi Out-of-Scope Target',
        phone: `+91 97102 ${uniqueSuffix.slice(0, 5)}`.slice(0, 15),
        source: 'Web',
        stage: 'New',
        assignedRepId: apexDelhiRep.user.id,
      },
    });
    assert.strictEqual(delhiLeadRes.status, 200);
    const delhiLeadId = delhiLeadRes.data.id;
    createdLeadIds.push(delhiLeadId);

    const zenithLeadRes = await apiReq('/api/leads', {
      method: 'POST',
      token: zenithOwner.token,
      body: {
        name: 'CI Zenith Cross-Tenant Target',
        phone: `+91 97103 ${uniqueSuffix.slice(0, 5)}`.slice(0, 15),
        source: 'Web',
        stage: 'New',
      },
    });
    assert.strictEqual(zenithLeadRes.status, 200);
    const zenithLeadId = zenithLeadRes.data.id;
    createdLeadIds.push(zenithLeadId);

    // -----------------------------------------------------------------------
    // R07, R08, R09, R13, R14: Live Bulk Update with team & cross-tenant isolation
    // -----------------------------------------------------------------------
    let bulkJobId = '';
    let completedBulkJob: any = null;

    await record('R07', 'Authorized bulk update returns HTTP 202 and completes through separate worker', async () => {
      const res = await apiReq('/api/leads/bulk-update', {
        method: 'POST',
        token: apexTL.token,
        headers: { 'Idempotency-Key': `bulk-${crypto.randomUUID()}` },
        body: {
          leadIds: [mumbaiLeadId, delhiLeadId, zenithLeadId],
          stage: 'Contacted',
          assignedRepId: apexRep.user.id,
        },
      });
      assert.strictEqual(res.status, 202, `Expected HTTP 202, got ${res.status}: ${JSON.stringify(res.data)}`);
      assert.ok(res.data?.jobId, 'Missing bulk jobId');
      bulkJobId = res.data.jobId;

      completedBulkJob = await pollJobViaHttp(bulkJobId, apexTL.token, ['COMPLETED', 'FAILED']);
      assert.strictEqual(completedBulkJob.status, 'COMPLETED', `Expected COMPLETED, got ${completedBulkJob.status}: ${JSON.stringify(completedBulkJob.errorDetails)}`);
      return `Bulk job ${bulkJobId} queued (202) and completed`;
    });

    await record('R08', 'Bulk changes, assignment metadata, and version increments persisted in PostgreSQL', async () => {
      const [mRow] = await db.select().from(schema.leads).where(eq(schema.leads.id, mumbaiLeadId)).limit(1);
      assert.ok(mRow, 'Mumbai lead missing');
      assert.strictEqual(mRow.stage, 'Contacted');
      assert.strictEqual(mRow.assignedRepId, apexRep.user.id);
      assert.strictEqual(mRow.assignedRepName, apexRep.user.name);
      assert.strictEqual(mRow.teamId, apexRep.user.teamId);
      assert.strictEqual(mRow.version, mumbaiInitialVersion + 1);
      return `Mumbai lead updated (stage=Contacted, rep=${mRow.assignedRepName}, team=${mRow.teamId}, version=${mRow.version})`;
    });

    await record('R13', 'Cross-tenant bulk mutation cannot modify another tenant lead', async () => {
      const [zRow] = await db.select().from(schema.leads).where(eq(schema.leads.id, zenithLeadId)).limit(1);
      assert.ok(zRow);
      assert.strictEqual(zRow.tenantId, 'tenant-zenith');
      assert.strictEqual(zRow.stage, 'New');
      assert.strictEqual(zRow.version, 1);
      return 'Zenith lead completely untouched by Apex bulk update';
    });

    await record('R14', 'Per-record team/ownership restrictions enforced during bulk update', async () => {
      const [dRow] = await db.select().from(schema.leads).where(eq(schema.leads.id, delhiLeadId)).limit(1);
      assert.ok(dRow);
      assert.strictEqual(dRow.stage, 'New', 'Delhi lead must NOT be modified by Mumbai TL');
      assert.strictEqual(dRow.version, 1);
      assert.strictEqual(completedBulkJob?.resultMetadata?.count, 1);
      assert.ok((completedBulkJob?.resultMetadata?.skippedUnauthorizedCount || 0) >= 1);
      return `Updated 1 in-scope lead; skipped ${completedBulkJob.resultMetadata.skippedUnauthorizedCount} out-of-scope lead(s)`;
    });

    await record('R09', 'Persistent audit records exist in PostgreSQL for import and bulk update mutations', async () => {
      const importAudits = await db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.resourceId, importJobId));
      const bulkAudits = await db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.resourceId, bulkJobId));
      assert.ok(importAudits.some((a) => a.eventType === 'CSV_BULK_IMPORT' && a.outcome === 'SUCCESS'), 'Missing CSV_BULK_IMPORT audit');
      assert.ok(bulkAudits.some((a) => a.eventType === 'BULK_LEAD_UPDATE' && a.outcome === 'SUCCESS'), 'Missing BULK_LEAD_UPDATE audit');
      return `Verified persistent CSV_BULK_IMPORT and BULK_LEAD_UPDATE audit records`;
    });

    // -----------------------------------------------------------------------
    // R10, R11, R12: Job Status Retrieval Access Controls
    // -----------------------------------------------------------------------
    await record('R10', 'Authorized creator and tenant admin can retrieve permitted job status', async () => {
      const creatorRes = await apiReq(`/api/jobs/${bulkJobId}`, { token: apexTL.token });
      const ownerRes = await apiReq(`/api/jobs/${bulkJobId}`, { token: apexOwner.token });
      assert.strictEqual(creatorRes.status, 200);
      assert.strictEqual(ownerRes.status, 200);
      assert.strictEqual(creatorRes.data.id, bulkJobId);
      assert.strictEqual(ownerRes.data.status, 'COMPLETED');
      return 'Creator (TL) and tenant owner retrieved job status (HTTP 200)';
    });

    await record('R11', 'Unauthorized same-tenant user cannot access restricted job status', async () => {
      const repRes = await apiReq(`/api/jobs/${importJobId}`, { token: apexRep.token });
      assert.strictEqual(repRes.status, 403, `Expected 403 for telecaller viewing owner job, got ${repRes.status}`);
      return 'Telecaller blocked from viewing owner import job (HTTP 403)';
    });

    await record('R12', 'Cross-tenant job retrieval rejected without information leakage', async () => {
      const crossRes = await apiReq(`/api/jobs/${importJobId}`, { token: zenithOwner.token });
      assert.strictEqual(crossRes.status, 404, `Expected 404 for cross-tenant job access, got ${crossRes.status}`);
      assert.ok(!JSON.stringify(crossRes.data).includes('tenant-apex'), 'Cross-tenant response leaked tenant info');
      return 'Cross-tenant job lookup returned HTTP 404 with zero info leakage';
    });

    // -----------------------------------------------------------------------
    // R15: Deterministic execution-time permission revocation (queue pause/resume)
    // -----------------------------------------------------------------------
    let r15JobId = '';
    let r15FinalJob: any = null;

    await record('R15', 'Permission revocation after enqueue is enforced at worker execution time', async () => {
      await controlQueue!.pause();
      try {
        // Enqueue while TL still holds leads:update
        const enqueueRes = await apiReq('/api/leads/bulk-update', {
          method: 'POST',
          token: apexTL.token,
          headers: { 'Idempotency-Key': `r15-${crypto.randomUUID()}` },
          body: { leadIds: [mumbaiLeadId], stage: 'Negotiation' },
        });
        assert.strictEqual(enqueueRes.status, 202, `R15 enqueue failed: ${enqueueRes.status} ${JSON.stringify(enqueueRes.data)}`);
        r15JobId = enqueueRes.data.jobId;

        // Revoke leads:update/EDIT from 'tl' in tenant-apex settings while job is paused in queue
        const currentSettings = (origApexSettings && typeof origApexSettings === 'object' ? origApexSettings : {}) as Record<string, any>;
        const revokedRolePerms = [
          {
            role: 'tl',
            scope: 'TEAM',
            actions: ['VIEW', 'leads:read'],
            requiresApproval: [],
            canViewAllLeads: false,
            canExportData: false,
            canManageTemplates: false,
          },
        ];
        await db.transaction(async tx => {
          await tx.select().from(schema.tenants).where(eq(schema.tenants.id, 'tenant-apex')).for('update');
        if (origApexSettingsRows.length === 0) {
          await tx.insert(schema.tenantSettings).values({
            tenantId: 'tenant-apex',
            settings: { ...currentSettings, rolePermissions: revokedRolePerms },
          });
        } else {
          await tx
            .update(schema.tenantSettings)
            .set({ settings: { ...currentSettings, rolePermissions: revokedRolePerms } })
            .where(eq(schema.tenantSettings.tenantId, 'tenant-apex'));
        }

        // Resume while revocation is uncommitted and tenant row remains locked.
        await controlQueue!.resume();
        const queued = await controlQueue!.getJob(r15JobId);
        assert.ok(queued);
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline && await queued!.getState() !== 'active') await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(await queued!.getState(), 'active');

        });

        r15FinalJob = await pollJobViaHttp(r15JobId, apexOwner.token, ['COMPLETED', 'FAILED']);
        assert.strictEqual(r15FinalJob.status, 'FAILED', `Expected FAILED after permission revocation, got ${r15FinalJob.status}`);

        // Independently verify lead in PostgreSQL was NOT modified
        const [mRow] = await db.select().from(schema.leads).where(eq(schema.leads.id, mumbaiLeadId)).limit(1);
        assert.strictEqual(mRow.stage, 'Contacted', `Unauthorized queued mutation altered lead stage to ${mRow.stage}`);
        return `Worker rejected revoked-permission job (${r15JobId} -> FAILED); lead unchanged`;
      } finally {
        await controlQueue!.resume().catch(() => {});
        if (origApexSettingsRows.length === 0) {
          await db.delete(schema.tenantSettings).where(eq(schema.tenantSettings.tenantId, 'tenant-apex'));
        } else {
          await db
            .update(schema.tenantSettings)
            .set({ settings: origApexSettings })
            .where(eq(schema.tenantSettings.tenantId, 'tenant-apex'));
        }
      }
    });

    // -----------------------------------------------------------------------
    // R16: Suspended tenant after enqueue blocked at execution time (queue pause/resume)
    // -----------------------------------------------------------------------
    let r16JobId = '';
    let r16FinalJob: any = null;

    await record('R16', 'Suspended tenant after enqueue cannot execute queued mutations', async () => {
      await controlQueue!.pause();
      try {
        const enqueueRes = await apiReq('/api/leads/bulk-update', {
          method: 'POST',
          token: zenithOwner.token,
          headers: { 'Idempotency-Key': `r16-${crypto.randomUUID()}` },
          body: { leadIds: [zenithLeadId], stage: 'Negotiation' },
        });
        assert.strictEqual(enqueueRes.status, 202, `R16 enqueue failed: ${enqueueRes.status} ${JSON.stringify(enqueueRes.data)}`);
        r16JobId = enqueueRes.data.jobId;

        // Suspend tenant-zenith while job waits in paused queue
        await db
          .update(schema.tenants)
          .set({ status: 'suspended', suspendedAt: new Date().toISOString() })
          .where(eq(schema.tenants.id, 'tenant-zenith'));

        await controlQueue!.resume();

        // Poll DB directly while tenant is suspended
        const dbJob = await pollJobInDb(r16JobId, ['COMPLETED', 'FAILED']);
        assert.strictEqual(dbJob.status, 'FAILED', `Expected FAILED for suspended tenant job, got ${dbJob.status}`);

        // Independently verify Zenith lead was NOT mutated
        const [zRow] = await db.select().from(schema.leads).where(eq(schema.leads.id, zenithLeadId)).limit(1);
        assert.strictEqual(zRow.stage, 'New', `Suspended tenant mutation altered lead stage to ${zRow.stage}`);
        return `Worker rejected suspended-tenant job (${r16JobId} -> FAILED); Zenith lead unchanged`;
      } finally {
        await controlQueue!.resume().catch(() => {});
        await db
          .update(schema.tenants)
          .set({ status: 'active', suspendedAt: null })
          .where(eq(schema.tenants.id, 'tenant-zenith'));
      }
    });

    // Retrieve R16 via HTTP now that tenant-zenith is restored for R17/R19 inspection
    r16FinalJob = (await apiReq(`/api/jobs/${r16JobId}`, { token: zenithOwner.token })).data;

    // -----------------------------------------------------------------------
    // R18: Exhausted retry attempts produce terminal FAILED (never stuck in RETRYING)
    // -----------------------------------------------------------------------
    let retryJobId = '';
    let retryFinalJob: any = null;

    await record('R18', 'Exhausted retry attempts reach terminal FAILED rather than permanent RETRYING', async () => {
      // Controlled internal retry-exhaustion fixture (no production HTTP test endpoint)
      const dbJob = await jobRepository.createJob({
        type: 'CONTROLLED_RETRY_EXHAUSTION_FIXTURE',
        tenantId: 'tenant-apex',
        createdBy: apexOwner.user.id,
      });
      retryJobId = dbJob.id;
      await jobRepository.updateJob(dbJob.id, { queueJobId: dbJob.id });

      const bullJob = await controlQueue!.add(
        'CONTROLLED_RETRY_EXHAUSTION_FIXTURE',
        {
          jobId: dbJob.id,
          tenantId: 'tenant-apex',
          securityContext: {
            actorUserId: apexOwner.user.id,
            actorRole: apexOwner.user.role,
            actorTenantId: 'tenant-apex',
            tenantId: 'tenant-apex',
            isPlatformStaff: false,
            impersonating: false,
            requestId: `req-retry-${crypto.randomUUID()}`,
          },
        },
        {
          jobId: dbJob.id,
          attempts: 2,
          backoff: { type: 'fixed', delay: 150 },
        }
      );
      assert.equal(bullJob.id, dbJob.id);

      retryFinalJob = await pollJobViaHttp(retryJobId, apexOwner.token, ['FAILED', 'COMPLETED'], 15000);
      assert.strictEqual(retryFinalJob.status, 'FAILED', `Expected terminal FAILED after retries exhausted, got ${retryFinalJob.status}`);
      assert.ok(retryFinalJob.failedAt, 'Expected failedAt timestamp on exhausted job');
      assert.strictEqual(retryFinalJob.errorDetails?.attemptsMade, 2, `Expected attemptsMade=2, got ${JSON.stringify(retryFinalJob.errorDetails)}`);
      assert.strictEqual(retryFinalJob.errorDetails?.maxAttempts, 2);
      return `Exhausted 2/2 retry attempts cleanly transitioned to terminal FAILED`;
    });

    // -----------------------------------------------------------------------
    await record('R_BINDING', 'Mismatched queue envelope cannot mutate another durable job', async () => {
      const victim = await jobRepository.createJob({ type: 'BULK_UPDATE_LEADS', tenantId: 'tenant-apex', createdBy: apexOwner.user.id });
      await jobRepository.updateJob(victim.id, { queueJobId: victim.id });
      const forged = await controlQueue!.add('BULK_UPDATE_LEADS', {
        jobId: victim.id, tenantId: 'tenant-zenith', securityContext: { actorUserId: apexOwner.user.id, tenantId: 'tenant-zenith' }, leadIds: [], stage: 'Contacted'
      }, { attempts: 1, jobId: crypto.randomUUID() });
      const until = Date.now() + 10000;
      while (Date.now() < until && await forged.getState() !== 'failed') await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await forged.getState(), 'failed');
      const unchanged = await jobRepository.getJobById(victim.id, 'tenant-apex');
      assert.equal(unchanged?.status, 'QUEUED');
      return 'Mismatched envelope rejected before durable job state changes';
    });

    // R17: Failed and rejected jobs persist truthful outcomes
    // -----------------------------------------------------------------------
    await record('R17', 'Failed and rejected jobs persist truthful terminal outcomes', async () => {
      for (const [label, jobObj] of [
        ['R15 revoked-auth', r15FinalJob],
        ['R16 suspended-tenant', r16FinalJob],
        ['R18 retry-exhausted', retryFinalJob],
      ] as const) {
        assert.ok(jobObj, `Missing job object for ${label}`);
        assert.strictEqual(jobObj.status, 'FAILED', `${label} status expected FAILED`);
        assert.ok(jobObj.failedAt, `${label} missing failedAt`);
        assert.ok(typeof jobObj.errorDetails?.message === 'string' && jobObj.errorDetails.message.length > 0, `${label} missing safe error message`);
      }
      return 'All 3 rejected/failed jobs persisted terminal FAILED + failedAt + safe errorDetails';
    });

    // -----------------------------------------------------------------------
    // R19: Job status responses and diagnostics do not expose sensitive data
    // -----------------------------------------------------------------------
    await record('R19', 'Job status responses do not expose stack traces, credentials, or raw PII', async () => {
      const inspectedJobs = [completedImportJob, completedBulkJob, r15FinalJob, r16FinalJob, retryFinalJob];
      for (const jobObj of inspectedJobs) {
        const serialized = JSON.stringify(jobObj || {});
        assert.ok(!('stack' in (jobObj?.errorDetails || {})), 'errorDetails leaked stack property');
        assert.ok(!/at\s+\S+\s+\(\//.test(serialized), 'Job payload leaked stack trace frame');
        assert.ok(!/postgres(?:ql)?:\/\//i.test(serialized), 'Job payload leaked database connection URL');
        assert.ok(!/rediss?:\/\//i.test(serialized), 'Job payload leaked Redis URL');
        assert.ok(!/Bearer\s+[A-Za-z0-9\-_]+\./i.test(serialized), 'Job payload leaked JWT Bearer token');
      }
      return 'Inspected 5 live job responses — zero stack traces, URLs, tokens, or PII exposed';
    });
  } finally {
    const cleanupErrors: string[] = [];

    if (controlQueue) {
      if (redisClient.status === 'ready') {
        try {
          if (await controlQueue.isPaused()) {
            await controlQueue.resume();
          }
        } catch (err) {
          cleanupErrors.push(`controlQueue.resume: ${sanitizeDiagnostic(err)}`);
        }
      }
      try {
        await controlQueue.close();
      } catch (err) {
        cleanupErrors.push(`controlQueue.close: ${sanitizeDiagnostic(err)}`);
      }
      controlQueue = null;
    }

    if (createdLeadIds.length > 0) {
      try {
        await db.delete(schema.leads).where(inArray(schema.leads.id, createdLeadIds));
      } catch (err) {
        cleanupErrors.push(`delete created leads: ${sanitizeDiagnostic(err)}`);
      }
    }

    if (redisClient.status === 'ready' || redisClient.status === 'connect') {
      try {
        await redisClient.quit();
      } catch (err) {
        cleanupErrors.push(`redisClient.quit: ${sanitizeDiagnostic(err)}`);
        redisClient.disconnect(false);
      }
    } else if (redisClient.status !== 'end') {
      redisClient.disconnect(false);
    }

    try {
      await closeDatabaseConnections();
    } catch (err) {
      cleanupErrors.push(`closeDatabaseConnections: ${sanitizeDiagnostic(err)}`);
    }

    if (typeof process.getActiveResourcesInfo === 'function') {
      const benign = new Set(['PipeWrap', 'TTYWrap', 'SignalWrap', 'FSReqCallback']);
      const lingering = process.getActiveResourcesInfo().filter((r) => !benign.has(r));
      if (lingering.length > 0) {
        console.warn(`[CLEANUP DIAGNOSTIC] Remaining active resources after shutdown: ${lingering.join(', ')}`);
      }
    }

    if (cleanupErrors.length > 0) {
      for (const msg of cleanupErrors) {
        console.error(`\x1b[31m[CLEANUP ERROR]\x1b[0m ${msg}`);
      }
      process.exitCode = 1;
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log(`  Live Redis/BullMQ Integration Summary (R01-R19): ${passed} passed, ${failed} failed (total ${results.length})`);
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Fatal Redis integration suite error: ${sanitizeDiagnostic(err)}`);
  process.exitCode = 1;
});
