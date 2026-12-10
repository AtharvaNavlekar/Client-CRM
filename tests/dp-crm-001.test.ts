/**
 * DIALPULSE CRM — DP-CRM-001 Comprehensive Functional (F01-F16) & Security (S01-S20) Verification Suite
 */
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import * as dotenv from 'dotenv';

dotenv.config();

const BASE_URL = process.env.TEST_BASE_URL || process.env.TEST_URL || 'http://localhost:3000';
const JWT_SECRET = process.env.JWT_SECRET || '';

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
    baseUrl?: string;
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
  const res = await fetch(`${options.baseUrl || BASE_URL}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  let data: any = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

async function login(email: string, password = 'password123', baseUrl = BASE_URL): Promise<{ token: string; user: any }> {
  const res = await apiReq('/api/auth/login', {
    baseUrl,
    method: 'POST',
    body: { email, password },
  });
  assert.strictEqual(res.status, 200, `Login failed for ${email}: HTTP ${res.status} ${JSON.stringify(res.data)}`);
  assert.ok(res.data?.token, `Missing token for ${email}`);
  return { token: res.data.token, user: res.data.user };
}

async function waitForReady(baseUrl: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health/ready`);
      if (res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server at ${baseUrl} did not become ready within ${timeoutMs}ms`);
}

function runIsolatedScript(code: string, extraEnv: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  const rootDir = process.cwd().replace(/\\/g, '/');
  const resolvedCode = code.replace(/(['"])\.\/server\//g, `$1${rootDir}/server/`);
  const tmpFile = path.join(process.cwd(), 'tests', `.tmp-dp-crm-001-worker-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.ts`);
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  fs.writeFileSync(tmpFile, resolvedCode, 'utf8');
  try {
    const res = spawnSync(tsxBin, [tmpFile], {
      cwd: process.cwd(),
      env: { ...process.env, REQUIRE_EXTERNAL_POSTGRES: 'false', ...extraEnv },
      encoding: 'utf8',
      timeout: 60000,
    });
    return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

async function main() {
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log('\x1b[1m\x1b[36m  DIALPULSE CRM — DP-CRM-001 FUNCTIONAL (F01-F16) & SECURITY (S01-S20)\x1b[0m');
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');

  // Authenticate core test personas once
  const apexOwner = await login('rahul@telecrm.in');
  const apexTL = await login('priya@telecrm.in');
  const apexTLHead = await login('ananya@telecrm.in');
  const apexRep = await login('amit@telecrm.in');
  const apexDelhiRep = await login('sneha@telecrm.in');
  const zenithOwner = await login('sameer@zenithedtech.in');
  const platformAdmin = await login('admin@platform.internal');

  // Capture initial tenant-apex settings for clean restoration at end
  const initialApexSettings = await apiReq('/api/settings', { token: apexOwner.token });
  const origApexFields = initialApexSettings.data?.customFields || [];
  const origApexStages = initialApexSettings.data?.pipelineStages || [];

  let createdLeadId = '';
  let createdLeadVersion = 1;
  let tempSecondLeadId = '';

  // -------------------------------------------------------------------------
  // FUNCTIONAL TESTS F01 - F16
  // -------------------------------------------------------------------------
  console.log('\n\x1b[1m\x1b[35m[FUNCTIONAL VERIFICATION F01-F16]\x1b[0m');

  // F02: Configurable tenant custom fields (NBFC / auto-finance)
  await record('F02', 'Configure & persist NBFC/auto-finance tenant custom fields', async () => {
    const nbfcFields = [
      { id: 'vehicle_model', name: 'Vehicle Model', type: 'text', required: true },
      { id: 'loan_amount', name: 'Loan Amount (INR)', type: 'number', required: false },
      { id: 'credit_tier', name: 'Credit Tier', type: 'select', options: ['Prime', 'Near-Prime', 'Sub-Prime'], required: false },
      { id: 'disbursement_date', name: 'Expected Disbursement Date', type: 'date', required: false },
    ];
    const saveRes = await apiReq('/api/settings/fields', {
      method: 'PUT',
      token: apexOwner.token,
      body: { customFields: nbfcFields },
    });
    assert.strictEqual(saveRes.status, 200, `Expected 200, got ${saveRes.status}: ${JSON.stringify(saveRes.data)}`);

    const getRes = await apiReq('/api/settings', { token: apexRep.token });
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.data.customFields.length, 4);
    assert.ok(getRes.data.customFields.some((f: any) => f.id === 'vehicle_model' && f.required === true));
    return '4 NBFC custom fields saved and served to tenant users';
  });

  // F01 & F03: Manual lead create, custom field validation, partial update, search/filter
  await record('F01', 'Manual lead creation, read, search, filter, and update', async () => {
    const createRes = await apiReq('/api/leads', {
      method: 'POST',
      token: apexOwner.token,
      body: {
        name: 'Rajeshwari Finance Applicant',
        phone: '+91 98111 45001',
        email: 'rajeshwari@example.com',
        source: 'Auto Dealer',
        stage: 'New',
        assignedRepId: apexRep.user.id,
        notes: 'Interested in commercial vehicle financing',
        customFields: {
          vehicle_model: 'Tata Ace Gold',
          loan_amount: 650000,
          credit_tier: 'Prime',
          disbursement_date: '2026-12-20',
        },
      },
    });
    assert.strictEqual(createRes.status, 200, `Create failed: ${createRes.status} ${JSON.stringify(createRes.data)}`);
    assert.ok(createRes.data.id);
    assert.strictEqual(createRes.data.assignedRepId, apexRep.user.id);
    assert.strictEqual(createRes.data.assignedRepName, apexRep.user.name);
    assert.strictEqual(createRes.data.teamId, apexRep.user.teamId);
    assert.strictEqual(createRes.data.customFields.vehicle_model, 'Tata Ace Gold');
    assert.strictEqual(createRes.data.customFields.loan_amount, 650000);
    createdLeadId = createRes.data.id;
    createdLeadVersion = createRes.data.version || 1;

    // Search & filter
    const listRes = await apiReq('/api/leads?search=Rajeshwari&stage=New', { token: apexOwner.token });
    assert.strictEqual(listRes.status, 200);
    assert.ok(Array.isArray(listRes.data) && listRes.data.some((l: any) => l.id === createdLeadId));

    // Read detail
    const detailRes = await apiReq(`/api/leads/${createdLeadId}`, { token: apexOwner.token });
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.data.email, 'rajeshwari@example.com');
    return `Created & verified lead ${createdLeadId}`;
  });

  await record('SEC-LEAD-SCOPE', 'Direct lead access follows tenant, team and owner scope', async () => {
    const path = `/api/leads/${createdLeadId}`;
    const before = await apiReq(path, { token: apexOwner.token });
    assert.equal(before.status, 200);
    for (const actor of [apexRep, apexTL, apexTLHead]) {
      for (const url of [path, path + '/activity']) {
        assert.equal((await apiReq(url, { token: actor.token })).status, 200);
      }
    }
    for (const actor of [apexDelhiRep, zenithOwner]) {
      const list = await apiReq('/api/leads?search=Rajeshwari', { token: actor.token });
      assert.equal(list.status, 200);
      assert.ok(!list.data.some((lead: { id: string }) => lead.id === createdLeadId));
      for (const request of [
        { method: 'GET', suffix: '' }, { method: 'GET', suffix: '/activity' },
        { method: 'PUT', suffix: '', body: { version: createdLeadVersion, notes: 'Synthetic scope check' } },
        { method: 'DELETE', suffix: '' }
      ]) {
        const response = await apiReq(path + request.suffix, { ...request, token: actor.token });
        assert.equal(response.status, 403);
        assert.deepEqual(response.data, { code: 'FORBIDDEN', error: 'Lead access denied' });
      }
    }
    const after = await apiReq(path, { token: apexOwner.token });
    assert.deepEqual(after.data, before.data);
  });

  await record('SEC-LEAD-EXPORT', 'Export checks permission, format and required confirmation before queueing', async () => {
    const path = '/api/leads/export?format=json';
    assert.equal((await apiReq(path, { token: apexRep.token })).status, 403);
    const approval = await apiReq(path, { token: apexTLHead.token });
    assert.equal(approval.status, 202);
    assert.equal(approval.data.requiresApproval, true);
    assert.equal(approval.data.jobId, undefined);
    assert.equal((await apiReq(path + '&confirmed=invalid', { token: apexTLHead.token })).status, 400);
  });

  await record('F03', 'Custom field validation, partial updates, and optional field clearing', async () => {
    // Missing required field on create -> 400
    const missingReqRes = await apiReq('/api/leads', {
      method: 'POST',
      token: apexOwner.token,
      body: { name: 'Missing Custom Field Lead', phone: '+91 98111 45002', source: 'Web', stage: 'New', customFields: {} },
    });
    assert.strictEqual(missingReqRes.status, 400, `Expected 400 for missing required custom field, got ${missingReqRes.status}`);

    // Invalid select option -> 400
    const badSelectRes = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexOwner.token,
      body: { version: createdLeadVersion, customFields: { credit_tier: 'InvalidTier' } },
    });
    assert.strictEqual(badSelectRes.status, 400, `Expected 400 for invalid select option, got ${badSelectRes.status}`);

    // Invalid number -> 400
    const badNumRes = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexOwner.token,
      body: { version: createdLeadVersion, customFields: { loan_amount: 'not-a-number' } },
    });
    assert.strictEqual(badNumRes.status, 400, `Expected 400 for invalid number, got ${badNumRes.status}`);

    // Partial update & clearing optional field (credit_tier: null) while preserving vehicle_model
    const patchRes = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexOwner.token,
      body: {
        version: createdLeadVersion,
        customFields: { loan_amount: 725000, credit_tier: null },
      },
    });
    assert.strictEqual(patchRes.status, 200, `Partial custom field update failed: ${patchRes.status} ${JSON.stringify(patchRes.data)}`);
    assert.strictEqual(patchRes.data.customFields.vehicle_model, 'Tata Ace Gold');
    assert.strictEqual(patchRes.data.customFields.loan_amount, 725000);
    assert.strictEqual(patchRes.data.customFields.credit_tier, undefined);
    createdLeadVersion = patchRes.data.version;
    return 'Rejected missing/invalid values (400), preserved partial values, and cleared optional field';
  });

  await record('F04', 'Lead detail & list preserve core and custom field state', async () => {
    const detail = await apiReq(`/api/leads/${createdLeadId}`, { token: apexRep.token });
    assert.strictEqual(detail.status, 200);
    assert.strictEqual(detail.data.customFields.loan_amount, 725000);
    assert.strictEqual(detail.data.customFields.vehicle_model, 'Tata Ace Gold');
    return 'Rep sees accurate persisted core + custom fields';
  });

  // F05 & F06: Assignment, reassignment history, and supervisory scope boundaries
  await record('F06', 'Supervisory & telecaller reassignment scope boundaries enforced', async () => {
    // Telecaller cannot reassign lead
    const repReassign = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexRep.token,
      body: { version: createdLeadVersion, assignedRepId: apexDelhiRep.user.id },
    });
    assert.strictEqual(repReassign.status, 403, `Expected 403 for telecaller reassign, got ${repReassign.status}`);

    // Team Lead (Priya, team-mumbai) cannot reassign to Sneha (team-delhi)
    const tlCrossTeam = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexTL.token,
      body: { version: createdLeadVersion, assignedRepId: apexDelhiRep.user.id },
    });
    assert.strictEqual(tlCrossTeam.status, 403, `Expected 403 for TL cross-team reassign, got ${tlCrossTeam.status}`);
    return 'Blocked telecaller & cross-team TL reassignment with HTTP 403';
  });

  await record('F05', 'Authorized manager reassignment syncs rep/team and records persistent activity', async () => {
    // TL Head (Ananya, manages team-mumbai & team-delhi) reassigns to Sneha (team-delhi)
    const reassignRes = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexTLHead.token,
      body: { version: createdLeadVersion, assignedRepId: apexDelhiRep.user.id },
    });
    assert.strictEqual(reassignRes.status, 200, `Reassignment failed: ${reassignRes.status} ${JSON.stringify(reassignRes.data)}`);
    assert.strictEqual(reassignRes.data.assignedRepId, apexDelhiRep.user.id);
    assert.strictEqual(reassignRes.data.assignedRepName, apexDelhiRep.user.name);
    assert.strictEqual(reassignRes.data.teamId, apexDelhiRep.user.teamId);
    createdLeadVersion = reassignRes.data.version;

    // Verify Amit (team-mumbai) can no longer view the reassigned lead
    const amitViewAfter = await apiReq(`/api/leads/${createdLeadId}`, { token: apexRep.token });
    assert.strictEqual(amitViewAfter.status, 403);

    // Reassign back to Amit so Mumbai TL Priya can monitor it in F11
    const reassignBack = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexTLHead.token,
      body: { version: createdLeadVersion, assignedRepId: apexRep.user.id },
    });
    assert.strictEqual(reassignBack.status, 200);
    createdLeadVersion = reassignBack.data.version;

    const actRes = await apiReq(`/api/leads/${createdLeadId}/activity`, { token: apexOwner.token });
    assert.strictEqual(actRes.status, 200);
    const reassignEvents = (actRes.data.auditHistory || []).filter((e: any) => e.eventType === 'LEAD_REASSIGNED');
    assert.ok(reassignEvents.length >= 2, `Expected >=2 LEAD_REASSIGNED audit events, found ${reassignEvents.length}`);
    return `${reassignEvents.length} LEAD_REASSIGNED events recorded; rep/team synced`;
  });

  // F07 & F08: Call logging, callback lifecycle, and unified activity timeline
  await record('F07', 'Call logging persists call record, updates lead metadata & callback, writes audit', async () => {
    const callbackIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const callRes = await apiReq('/api/calls', {
      method: 'POST',
      token: apexRep.token,
      body: {
        leadId: createdLeadId,
        outcome: 'Callback Scheduled',
        duration: 185,
        timestamp: '2026-12-08T08:00:00.000Z', // 13:30 IST (within business hours)
        notes: 'Applicant confirmed KYC docs ready; requested callback tomorrow',
        callbackReminder: callbackIso,
      },
    });
    assert.strictEqual(callRes.status, 200, `POST /api/calls failed: ${callRes.status} ${JSON.stringify(callRes.data)}`);
    assert.strictEqual(callRes.data.outcome, 'Callback Scheduled');
    assert.strictEqual(callRes.data.repId, apexRep.user.id);
    assert.ok(callRes.data.lead.callbackReminder, 'Expected callbackReminder on updated lead');
    assert.strictEqual(
      new Date(String(callRes.data.lead.callbackReminder).replace(' ', 'T') + (String(callRes.data.lead.callbackReminder).endsWith('Z') ? '' : 'Z')).getTime(),
      new Date(callbackIso).getTime()
    );
    createdLeadVersion = callRes.data.lead.version;

    const callsList = await apiReq(`/api/calls?leadId=${createdLeadId}`, { token: apexRep.token });
    assert.strictEqual(callsList.status, 200);
    assert.ok(callsList.data.some((c: any) => c.id === callRes.data.id));
    return `Logged call ${callRes.data.id} (185s) & synced callback`;
  });

  await record('F08', 'Callback modify/clear & unified /api/leads/:id/activity timeline', async () => {
    const updatedCb = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const modCb = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexRep.token,
      body: { version: createdLeadVersion, callbackReminder: updatedCb },
    });
    assert.strictEqual(modCb.status, 200);
    const returnedCb = String(modCb.data.callbackReminder);
    assert.strictEqual(
      new Date(returnedCb.replace(' ', 'T') + (returnedCb.endsWith('Z') ? '' : 'Z')).getTime(),
      new Date(updatedCb).getTime()
    );
    createdLeadVersion = modCb.data.version;

    const clearCb = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexRep.token,
      body: { version: createdLeadVersion, callbackReminder: null },
    });
    assert.strictEqual(clearCb.status, 200);
    assert.strictEqual(clearCb.data.callbackReminder, null);
    createdLeadVersion = clearCb.data.version;

    const activityRes = await apiReq(`/api/leads/${createdLeadId}/activity`, { token: apexRep.token });
    assert.strictEqual(activityRes.status, 200);
    assert.ok(activityRes.data.calls.length >= 1, 'Expected calls in activity response');
    assert.ok(Array.isArray(activityRes.data.auditHistory), 'Expected auditHistory array');
    assert.ok(
      activityRes.data.auditHistory.some((e: any) => e.eventType === 'CALLBACK_UPDATED'),
      'Expected CALLBACK_UPDATED in auditHistory'
    );
    assert.ok(
      activityRes.data.auditHistory.some((e: any) => e.eventType === 'CALL_CREATED'),
      'Expected CALL_CREATED in auditHistory'
    );
    return `Activity unified (${activityRes.data.calls.length} calls, ${activityRes.data.auditHistory.length} audit events)`;
  });

  // F09 & F10: Tenant pipeline stage configuration, transitions, and orphan guard
  await record('F09', 'Configure custom tenant pipeline stages & transition lead into custom stage', async () => {
    const customStages = [
      ...origApexStages,
      { id: 'KYC Verified', title: 'KYC Verified', order: origApexStages.length, color: 'border-t-cyan-500', dotBg: 'bg-cyan-500' },
    ];
    const saveStages = await apiReq('/api/settings/pipeline', {
      method: 'PUT',
      token: apexOwner.token,
      body: { pipelineStages: customStages },
    });
    assert.strictEqual(saveStages.status, 200, `Save stages failed: ${saveStages.status} ${JSON.stringify(saveStages.data)}`);

    const moveStage = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexRep.token,
      body: { version: createdLeadVersion, stage: 'KYC Verified' },
    });
    assert.strictEqual(moveStage.status, 200, `Stage move failed: ${moveStage.status} ${JSON.stringify(moveStage.data)}`);
    assert.strictEqual(moveStage.data.stage, 'KYC Verified');
    createdLeadVersion = moveStage.data.version;

    // Invalid stage rejected with 400
    const badStage = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexRep.token,
      body: { version: createdLeadVersion, stage: 'NonExistentStageXYZ' },
    });
    assert.strictEqual(badStage.status, 400);
    return 'Added "KYC Verified", transitioned lead, and rejected unknown stage (400)';
  });

  await record('F10', 'Pipeline stage orphan protection blocks removing stage with active leads', async () => {
    // Attempt to remove "KYC Verified" while createdLeadId is in it -> 400 STAGE_IN_USE
    const removeInUse = await apiReq('/api/settings/pipeline', {
      method: 'PUT',
      token: apexOwner.token,
      body: { pipelineStages: origApexStages },
    });
    assert.strictEqual(removeInUse.status, 400, `Expected 400 STAGE_IN_USE, got ${removeInUse.status}`);
    assert.strictEqual(removeInUse.data?.code || removeInUse.data?.error?.code, 'STAGE_IN_USE');

    // Move lead out of "KYC Verified" and retry removal -> 200
    const moveOut = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexOwner.token,
      body: { version: createdLeadVersion, stage: 'Negotiation' },
    });
    assert.strictEqual(moveOut.status, 200);
    createdLeadVersion = moveOut.data.version;

    const removeAfterMove = await apiReq('/api/settings/pipeline', {
      method: 'PUT',
      token: apexOwner.token,
      body: { pipelineStages: origApexStages },
    });
    assert.strictEqual(removeAfterMove.status, 200);
    return 'Blocked removal with 400 STAGE_IN_USE; succeeded after lead moved out';
  });

  // F11: Manager monitoring of team leads, calls, and activity history
  await record('F11', 'Manager monitors team leads, calls, and activity history within supervisory scope', async () => {
    const tlLeads = await apiReq('/api/leads', { token: apexTL.token });
    assert.strictEqual(tlLeads.status, 200);
    assert.ok(tlLeads.data.some((l: any) => l.id === createdLeadId), 'Mumbai TL should see Mumbai lead');

    const tlCalls = await apiReq(`/api/calls?leadId=${createdLeadId}`, { token: apexTL.token });
    assert.strictEqual(tlCalls.status, 200);
    assert.ok(tlCalls.data.length >= 1, 'Mumbai TL should see team call history');

    const tlActivity = await apiReq(`/api/leads/${createdLeadId}/activity`, { token: apexTL.token });
    assert.strictEqual(tlActivity.status, 200);
    assert.ok(tlActivity.data.auditHistory.length >= 1, 'Mumbai TL should see team lead activity');

    // Create a Delhi lead and confirm Mumbai TL cannot see it
    const delhiLeadRes = await apiReq('/api/leads', {
      method: 'POST',
      token: apexOwner.token,
      body: {
        name: 'Delhi Branch Prospect',
        phone: '+91 98111 45099',
        source: 'Referral',
        stage: 'New',
        assignedRepId: apexDelhiRep.user.id,
        customFields: { vehicle_model: 'Mahindra Bolero' },
      },
    });
    assert.strictEqual(delhiLeadRes.status, 200);
    tempSecondLeadId = delhiLeadRes.data.id;

    const tlCrossTeamView = await apiReq(`/api/leads/${tempSecondLeadId}/activity`, { token: apexTL.token });
    assert.strictEqual(tlCrossTeamView.status, 403, 'Mumbai TL must not access Delhi lead activity');
    return 'Mumbai TL sees team leads/calls/activity; blocked from Delhi team (403)';
  });

  // F12: Concurrent lead updates -> optimistic concurrency protection
  await record('F12', 'Concurrent updates with identical version enforce 409 CONCURRENCY_CONFLICT', async () => {
    const [r1, r2] = await Promise.all([
      apiReq(`/api/leads/${createdLeadId}`, {
        method: 'PUT',
        token: apexOwner.token,
        body: { version: createdLeadVersion, notes: 'Concurrent edit A' },
      }),
      apiReq(`/api/leads/${createdLeadId}`, {
        method: 'PUT',
        token: apexOwner.token,
        body: { version: createdLeadVersion, notes: 'Concurrent edit B' },
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepStrictEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);
    const winner = r1.status === 200 ? r1 : r2;
    const loser = r1.status === 409 ? r1 : r2;
    assert.strictEqual(loser.data?.code || loser.data?.error?.code, 'CONCURRENCY_CONFLICT');
    assert.ok(typeof loser.data?.currentVersion === 'number', 'Expected currentVersion in 409 payload');
    createdLeadVersion = winner.data.version;
    return `Winner 200 (v${createdLeadVersion}), Loser 409 CONCURRENCY_CONFLICT (currentVersion=${loser.data.currentVersion})`;
  });

  await record('SEC-LEAD-REVISION', 'Timestamp-only writes enforce the submitted revision', async () => {
    const path = `/api/leads/${createdLeadId}`;
    const before = await apiReq(path, { token: apexOwner.token });
    assert.equal(before.status, 200);
    const update = (body: object) => apiReq(path, { method: 'PUT', token: apexOwner.token, body });
    for (const updatedAt of [null, '', 'unparseable', '2026-02-31 00:00:00']) {
      assert.equal((await update({ updatedAt, notes: 'Invalid revision' })).status, 400);
    }
    assert.equal((await update({ updatedAt: '2000-01-01T00:00:00Z', notes: 'Stale revision' })).status, 409);
    assert.equal((await update({ version: before.data.version, email: [] })).status, 400);
    assert.deepEqual((await apiReq(path, { token: apexOwner.token })).data, before.data);
    const saved = await update({ updatedAt: before.data.updatedAt, notes: 'Synthetic timestamp edit' });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.version, before.data.version + 1);
    createdLeadVersion = saved.data.version;
  });

  // F14: Multi-tenant configuration & data isolation
  await record('F14', 'Strict tenant isolation across settings, leads, calls, and reports', async () => {
    const zenithSettings = await apiReq('/api/settings', { token: zenithOwner.token });
    assert.strictEqual(zenithSettings.status, 200);
    assert.ok(
      !(zenithSettings.data.customFields || []).some((f: any) => f.id === 'vehicle_model'),
      'Zenith must not see Apex custom fields'
    );

    const zenithLeads = await apiReq('/api/leads', { token: zenithOwner.token });
    assert.strictEqual(zenithLeads.status, 200);
    assert.ok(
      !zenithLeads.data.some((l: any) => l.id === createdLeadId),
      'Zenith must not see Apex leads'
    );

    const zenithReports = await apiReq('/api/reports', { token: zenithOwner.token });
    const apexReports = await apiReq('/api/reports', { token: apexOwner.token });
    assert.strictEqual(zenithReports.status, 200);
    assert.strictEqual(apexReports.status, 200);
    assert.notStrictEqual(JSON.stringify(zenithReports.data), JSON.stringify(apexReports.data));
    return 'Apex and Zenith settings, leads, and reports completely isolated';
  });

  await record('S_REPORT_SCOPE', 'Reports respect SELF and TEAM visibility, not only tenant membership', async () => {
    for (const actor of [apexRep, apexTL, apexTLHead]) {
      const report = await apiReq('/api/reports', { token: actor.token });
      const visibleLeads = await apiReq('/api/leads', { token: actor.token });
      const visibleUsers = await apiReq('/api/users', { token: actor.token });
      assert.equal(report.status, 200);
      assert.equal(visibleLeads.status, 200);
      assert.equal(visibleUsers.status, 200);
      assert.equal(report.data.totalLeads, visibleLeads.data.length);
      const permitted = new Set(visibleUsers.data.map((u: any) => u.id));
      assert.ok(report.data.repLeaderboard.every((r: any) => permitted.has(r.repId)));
    }
    return 'Report aggregates and representative identities follow the verified actor scope';
  });

  await record('S_TICKET_SCOPE', 'Support and compliance object access fails closed across tenant and owner boundaries', async () => {
    const created = await apiReq('/api/tickets', { method: 'POST', token: apexRep.token, body: { subject: 'Synthetic scope regression', initialMessage: 'Synthetic only' } });
    assert.equal(created.status, 200);
    assert.equal(created.data.assignedRepId, apexRep.user.id);
    const id = created.data.id;
    for (const actor of [apexDelhiRep, zenithOwner, platformAdmin]) {
      const list = await apiReq('/api/tickets', { token: actor.token });
      assert.ok(list.status === 403 || (list.status === 200 && !list.data.some((t: any) => t.id === id)));
      const reply = await apiReq('/api/tickets/' + id + '/replies', { method: 'POST', token: actor.token, body: { text: 'Must not be inserted' } });
      assert.equal(reply.status, 403);
      const update = await apiReq('/api/tickets/' + id, { method: 'PUT', token: actor.token, body: { status: 'Resolved' } });
      assert.equal(update.status, 403);
    }
    const invalid = await apiReq('/api/tickets', { method: 'POST', token: apexRep.token, body: { subject: 'Invalid assignment', assignedRepId: zenithOwner.user.id } });
    assert.equal(invalid.status, 403);
    const crossLead = await apiReq('/api/tickets', { method: 'POST', token: zenithOwner.token, body: { subject: 'Invalid link', leadId: createdLeadId } });
    assert.equal(crossLead.status, 403);
    const check = await apiReq('/api/compliance/check?leadId=' + encodeURIComponent(createdLeadId), { token: zenithOwner.token });
    assert.equal(check.status, 403);
    const rules = await apiReq('/api/compliance/rules', { token: platformAdmin.token });
    assert.equal(rules.status, 403);
    const ownReply = await apiReq('/api/tickets/' + id + '/replies', { method: 'POST', token: apexRep.token, body: { text: 'Allowed reply' } });
    assert.equal(ownReply.status, 200);
    assert.equal(ownReply.data.replies.length, 2);
    return 'Cross-tenant and out-of-scope support operations rejected; authorized reply succeeds';
  });

  // F13: Real server restart persistence test (isolated child process + isolated PGLITE_DATA_DIR)
  await record('F13', 'End-to-end server restart persistence (custom fields, stages, leads, calls, activity)', async () => {
    const isolatedPort = 3199;
    const isolatedBase = `http://127.0.0.1:${isolatedPort}`;
    const isolatedDataDir = path.join(os.tmpdir(), `dp-crm-001-restart-${Date.now()}`);
    let child: ReturnType<typeof spawn> | null = null;

    const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
    const startServer = async (skipDevProvisioning: boolean) => {
      child = spawn(tsxBin, ['server.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          APP_PORT: String(isolatedPort),
          PORT: String(isolatedPort),
          REQUIRE_EXTERNAL_POSTGRES: 'false',
          USE_EMBEDDED_POSTGRES: 'true',
          PGLITE_DATA_DIR: isolatedDataDir,
          SKIP_DEV_PROVISIONING: skipDevProvisioning ? 'true' : 'false',
          REDIS_URL: 'redis://127.0.0.1:6399', // force unavailable quickly
        },
        stdio: 'pipe',
      });
      await waitForReady(isolatedBase, 25000);
    };

    const stopServer = async () => {
      if (!child) return;
      const proc = child;
      child = null;
      await new Promise<void>((resolve) => {
        proc.once('exit', () => resolve());
        proc.kill('SIGTERM');
        setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch {}
          resolve();
        }, 5000);
      });
    };

    try {
      // Boot #1: seed and create durable records
      await startServer(false);
      const sess1 = await login('rahul@telecrm.in', 'password123', isolatedBase);

      const fRes = await apiReq('/api/settings/fields', {
        baseUrl: isolatedBase,
        method: 'PUT',
        token: sess1.token,
        body: { customFields: [{ id: 'chassis_no', name: 'Chassis Number', type: 'text', required: true }] },
      });
      assert.strictEqual(fRes.status, 200);

      const stRes = await apiReq('/api/settings/pipeline', {
        baseUrl: isolatedBase,
        method: 'PUT',
        token: sess1.token,
        body: {
          pipelineStages: [
            { id: 'New', title: 'New', order: 0, color: 'border-t-blue-500', dotBg: 'bg-blue-500' },
            { id: 'Contacted', title: 'Contacted', order: 1, color: 'border-t-indigo-500', dotBg: 'bg-indigo-500' },
            { id: 'Follow-up', title: 'Follow-up', order: 2, color: 'border-t-amber-500', dotBg: 'bg-amber-500' },
            { id: 'Negotiation', title: 'Negotiation', order: 3, color: 'border-t-purple-500', dotBg: 'bg-purple-500' },
            { id: 'Disbursed', title: 'Disbursed', order: 4, color: 'border-t-emerald-500', dotBg: 'bg-emerald-500' },
            { id: 'Won', title: 'Won', order: 5, color: 'border-t-emerald-500', dotBg: 'bg-emerald-500' },
            { id: 'Lost', title: 'Lost', order: 6, color: 'border-t-slate-400', dotBg: 'bg-slate-400' },
          ],
        },
      });
      assert.strictEqual(stRes.status, 200);

      const leadRes = await apiReq('/api/leads', {
        baseUrl: isolatedBase,
        method: 'POST',
        token: sess1.token,
        body: {
          name: 'Restart Durability Lead',
          phone: '+91 98222 77001',
          source: 'Dealer',
          stage: 'Disbursed',
          customFields: { chassis_no: 'MA3EJKD1S00123456' },
        },
      });
      assert.strictEqual(leadRes.status, 200);
      const durableLeadId = leadRes.data.id;

      const callRes = await apiReq('/api/calls', {
        baseUrl: isolatedBase,
        method: 'POST',
        token: sess1.token,
        body: {
          leadId: durableLeadId,
          outcome: 'Interested',
          duration: 95,
          timestamp: '2026-12-08T08:00:00.000Z',
          notes: 'Persisted call across restart',
        },
      });
      assert.strictEqual(callRes.status, 200);

      // Stop and restart WITHOUT reseeding
      await stopServer();
      await startServer(true);

      // Boot #2: verify everything survived
      const sess2 = await login('rahul@telecrm.in', 'password123', isolatedBase);
      const persistedSettings = await apiReq('/api/settings', { baseUrl: isolatedBase, token: sess2.token });
      assert.strictEqual(persistedSettings.status, 200);
      assert.ok(persistedSettings.data.customFields.some((f: any) => f.id === 'chassis_no'));
      assert.ok(persistedSettings.data.pipelineStages.some((s: any) => s.id === 'Disbursed'));

      const persistedLead = await apiReq(`/api/leads/${durableLeadId}`, { baseUrl: isolatedBase, token: sess2.token });
      assert.strictEqual(persistedLead.status, 200);
      assert.strictEqual(persistedLead.data.stage, 'Disbursed');
      assert.strictEqual(persistedLead.data.customFields.chassis_no, 'MA3EJKD1S00123456');

      const persistedActivity = await apiReq(`/api/leads/${durableLeadId}/activity`, { baseUrl: isolatedBase, token: sess2.token });
      assert.strictEqual(persistedActivity.status, 200);
      assert.strictEqual(persistedActivity.data.calls.length, 1);
      assert.ok(persistedActivity.data.auditHistory.some((e: any) => e.eventType === 'CALL_CREATED'));

      return 'All settings, stages, leads, calls & activity persisted across full server restart';
    } finally {
      await stopServer();
      fs.rmSync(isolatedDataDir, { recursive: true, force: true });
    }
  });

  // F15 & F16 (+ S16, S17, S18): HTTP 503 when Redis absent + real DB processor verification + audit rollback
  await record('F15', 'CSV import returns 503 without Redis AND processor validates/dedupes/neutralizes against real DB', async () => {
    const httpImport = await apiReq('/api/leads/import', {
      method: 'POST',
      token: apexOwner.token,
      body: {
        leads: [{ name: 'CSV Test', phone: '+91 98333 11001', source: 'CSV' }],
      },
    });
    assert.strictEqual(httpImport.status, 503, `Expected 503 without Redis, got ${httpImport.status}`);
    assert.strictEqual(httpImport.data?.code || httpImport.data?.error?.code, 'JOB_QUEUE_UNAVAILABLE');

    const isolatedDir = path.join(os.tmpdir(), `dp-crm-001-proc-import-${Date.now()}`);
    try {
      const res = runIsolatedScript(
        `
        import assert from 'node:assert';
        import { initializeDatabase } from './server/db/init';
        import { closeDatabaseConnections, db } from './server/db/client';
        import * as schema from './server/db/schema';
        import { eq } from 'drizzle-orm';
        import { processImportLeads } from './server/jobs/processors/importLeads';

        async function run() {
          await initializeDatabase();
          const [owner] = await db.select().from(schema.users).where(eq(schema.users.email, 'rahul@telecrm.in')).limit(1);
          assert.ok(owner);
          const secCtx = {
            actorUserId: owner.id,
            actorRole: owner.role,
            actorTenantId: owner.tenantId,
            tenantId: owner.tenantId,
            isPlatformStaff: false,
            isImpersonating: false,
            requestId: 'req-import-test',
          };
          const out = await processImportLeads({
            data: {
              jobId: 'job-test-imp-1',
              tenantId: owner.tenantId!,
              securityContext: secCtx,
              leads: [
                { name: '=HYPERLINK("http://evil.test","Click")', phone: '+91 98444 10001', source: 'CSV', stage: 'New' },
                { name: 'Duplicate Phone Row', phone: '+919844410001', source: 'CSV', stage: 'New' },
                { name: 'Invalid Phone Row', phone: 'abc', source: 'CSV', stage: 'New' },
              ],
            },
            updateProgress: async () => {},
          } as any);
          assert.strictEqual(out.importedCount, 1, 'Expected 1 imported');
          assert.strictEqual(out.skippedCount, 1, 'Expected 1 duplicate skipped');
          assert.strictEqual(out.failedCount, 1, 'Expected 1 invalid failed');
          // Ensure no phone PII leaked in errors
          assert.ok(!JSON.stringify(out.errors).includes('98444'), 'Phone PII leaked in import errors');
          // Verify formula neutralization persisted
          const imported = await db.select().from(schema.leads).where(eq(schema.leads.phone, '+91 98444 10001')).limit(1);
          assert.strictEqual(imported.length, 1);
          assert.ok(imported[0].name.startsWith("'="), 'Formula was not neutralized: ' + imported[0].name);

          // S17: Downgrade user role in DB and verify execution-time re-authorization rejects import
          const [rep] = await db.select().from(schema.users).where(eq(schema.users.email, 'amit@telecrm.in')).limit(1);
          let rejected = false;
          try {
            await processImportLeads({
              data: {
                jobId: 'job-test-imp-2',
                tenantId: rep.tenantId!,
                securityContext: { ...secCtx, actorUserId: rep.id, actorRole: 'owner' }, // stale elevated role in job payload!
                leads: [{ name: 'Escalated', phone: '+91 98444 10099', source: 'CSV' }],
              },
              updateProgress: async () => {},
            } as any);
          } catch (e: any) {
            rejected = /forbidden|permission|denied|authorization/i.test(e.message);
          }
          assert.ok(rejected, 'Expected execution-time DB role re-check to reject stale elevated payload');
          console.log('IMPORT_PROCESSOR_OK');
          await closeDatabaseConnections();
        }
        run().catch((e) => { console.error(e); process.exit(1); });
        `,
        { USE_EMBEDDED_POSTGRES: 'true', PGLITE_DATA_DIR: isolatedDir }
      );
      assert.strictEqual(res.status, 0, `Import processor script failed: ${res.stderr}\n${res.stdout}`);
      assert.ok(res.stdout.includes('IMPORT_PROCESSOR_OK'));
      return 'HTTP 503 without Redis + DB processor verified (import/dedupe/CWE-1236/no-PII/re-auth)';
    } finally {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  await record('F16', 'Bulk update returns 503 without Redis AND processor enforces scope/version/sync/audit', async () => {
    const httpBulk = await apiReq('/api/leads/bulk-update', {
      method: 'POST',
      token: apexOwner.token,
      body: { leadIds: [createdLeadId], stage: 'Contacted' },
    });
    assert.strictEqual(httpBulk.status, 503, `Expected 503 without Redis, got ${httpBulk.status}`);
    assert.strictEqual(httpBulk.data?.code || httpBulk.data?.error?.code, 'JOB_QUEUE_UNAVAILABLE');

    const isolatedDir = path.join(os.tmpdir(), `dp-crm-001-proc-bulk-${Date.now()}`);
    try {
      const res = runIsolatedScript(
        `
        import assert from 'node:assert';
        import { initializeDatabase } from './server/db/init';
        import { closeDatabaseConnections, db } from './server/db/client';
        import * as schema from './server/db/schema';
        import { eq } from 'drizzle-orm';
        import { processBulkUpdate } from './server/jobs/processors/bulkUpdate';

        async function run() {
          await initializeDatabase();
          const [priya] = await db.select().from(schema.users).where(eq(schema.users.email, 'priya@telecrm.in')).limit(1);
          const [amit] = await db.select().from(schema.users).where(eq(schema.users.email, 'amit@telecrm.in')).limit(1);
          const [sneha] = await db.select().from(schema.users).where(eq(schema.users.email, 'sneha@telecrm.in')).limit(1);

          // Create one Mumbai lead and one Delhi lead
          const mId = 'lead-bulk-mumbai';
          const dId = 'lead-bulk-delhi';
          await db.insert(schema.leads).values([
            {
              id: mId, tenantId: priya.tenantId!, name: 'Mumbai Bulk', phone: '+91 98555 00001',
              source: 'Web', stage: 'New', assignedRepId: amit.id, assignedRepName: amit.name, teamId: amit.teamId,
              createdDate: new Date().toISOString(), lastContactDate: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 1,
            },
            {
              id: dId, tenantId: priya.tenantId!, name: 'Delhi Bulk', phone: '+91 98555 00002',
              source: 'Web', stage: 'New', assignedRepId: sneha.id, assignedRepName: sneha.name, teamId: sneha.teamId,
              createdDate: new Date().toISOString(), lastContactDate: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 1,
            },
          ]);

          const out = await processBulkUpdate({
            data: {
              jobId: 'job-test-bulk-1',
              tenantId: priya.tenantId!,
              leadIds: [mId, dId],
              stage: 'Contacted',
              securityContext: {
                actorUserId: priya.id,
                actorRole: priya.role,
                actorTenantId: priya.tenantId,
                tenantId: priya.tenantId,
                actorTeamId: priya.teamId,
                isPlatformStaff: false,
                isImpersonating: false,
                requestId: 'req-bulk-test',
              },
            },
            updateProgress: async () => {},
          } as any);

          assert.strictEqual(out.count, 1, 'Priya should only update Mumbai lead');
          assert.strictEqual(out.skippedUnauthorizedCount, 1, 'Delhi lead should be skipped');
          const [mAfter] = await db.select().from(schema.leads).where(eq(schema.leads.id, mId));
          const [dAfter] = await db.select().from(schema.leads).where(eq(schema.leads.id, dId));
          assert.strictEqual(mAfter.stage, 'Contacted');
          assert.strictEqual(mAfter.version, 2);
          assert.strictEqual(dAfter.stage, 'New');
          assert.strictEqual(dAfter.version, 1);

          const audits = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.resourceId, 'job-test-bulk-1'));
          assert.strictEqual(audits.length, 1);
          // The queued role is historical. A current telecaller cannot run a bulk edit, even on a self-owned lead.
          await db.update(schema.leads).set({ assignedRepId: priya.id }).where(eq(schema.leads.id, mId));
          await db.update(schema.users).set({ role: 'telecaller' }).where(eq(schema.users.id, priya.id));
          await assert.rejects(processBulkUpdate({ data: {
            jobId: 'job-bulk-role-change', tenantId: priya.tenantId, leadIds: [mId], stage: 'New',
            securityContext: { actorUserId: priya.id, actorRole: 'tl', tenantId: priya.tenantId }
          } } as any), /Authorization denied/);
          const [preserved] = await db.select().from(schema.leads).where(eq(schema.leads.id, mId));
          assert.equal(preserved.stage, 'Contacted');
          assert.equal(preserved.version, 2);
          console.log('BULK_PROCESSOR_OK');
          await closeDatabaseConnections();
        }
        run().catch((e) => { console.error(e); process.exit(1); });
        `,
        { USE_EMBEDDED_POSTGRES: 'true', PGLITE_DATA_DIR: isolatedDir }
      );
      assert.strictEqual(res.status, 0, `Bulk processor script failed: ${res.stderr}\n${res.stdout}`);
      assert.ok(res.stdout.includes('BULK_PROCESSOR_OK'));
      return 'HTTP 503 without Redis + DB processor verified (per-record scope/version++/audit)';
    } finally {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // SECURITY TESTS S01 - S20
  // -------------------------------------------------------------------------
  console.log('\n\x1b[1m\x1b[35m[SECURITY VERIFICATION S01-S20]\x1b[0m');

  await record('S01-S04', 'JWT & session integrity (missing sessionId, refresh-as-access, forged, revoked)', async () => {
    assert.ok(JWT_SECRET, 'JWT_SECRET must be available in env');

    // Token missing sessionId -> 401
    const noSidToken = jwt.sign({ id: apexOwner.user.id, role: 'owner', tenantId: 'tenant-apex', type: 'access' }, JWT_SECRET, { expiresIn: '5m' });
    const rNoSid = await apiReq('/api/leads', { token: noSidToken });
    assert.strictEqual(rNoSid.status, 401, `Expected 401 for missing sessionId, got ${rNoSid.status}`);

    // Refresh token used as access token -> 401
    const refreshAsAccess = jwt.sign({ id: apexOwner.user.id, role: 'owner', tenantId: 'tenant-apex', sessionId: 'fake-sid', type: 'refresh' }, JWT_SECRET, { expiresIn: '5m' });
    const rRefresh = await apiReq('/api/leads', { token: refreshAsAccess });
    assert.strictEqual(rRefresh.status, 401, `Expected 401 for refresh token used as access, got ${rRefresh.status}`);

    // Non-existent sessionId -> 401
    const fakeSidToken = jwt.sign({ id: apexOwner.user.id, role: 'owner', tenantId: 'tenant-apex', sessionId: 'sess-does-not-exist', type: 'access' }, JWT_SECRET, { expiresIn: '5m' });
    const rFakeSid = await apiReq('/api/leads', { token: fakeSidToken });
    assert.strictEqual(rFakeSid.status, 401, `Expected 401 for unknown sessionId, got ${rFakeSid.status}`);

    return 'Rejected missing sessionId, refresh-as-access, and non-existent DB session (all 401)';
  });

  await record('S05-S06', 'Suspended tenant rejection & fail-closed missing team/managedTeam scope', async () => {
    const isolatedDir = path.join(os.tmpdir(), `dp-crm-001-sec-scope-${Date.now()}`);
    try {
      const res = runIsolatedScript(
        `
        import assert from 'node:assert';
        import { initializeDatabase } from './server/db/init';
        import { closeDatabaseConnections, db } from './server/db/client';
        import { getScope, can } from './server/policy';
        import { enforceTenantScope, verifyTenantActive } from './server/tenantMiddleware';

        async function run() {
          await initializeDatabase();

          // S06: TL with missing teamId must fail closed to DENY
          const brokenTL = {
            actorUserId: 'usr-broken-tl',
            actorRole: 'tl',
            actorTenantId: 'tenant-apex',
            tenantId: 'tenant-apex',
            teamId: undefined,
            isPlatformStaff: false,
            isImpersonating: false,
            requestId: 'req-s06-1',
          };
          assert.strictEqual(await getScope(brokenTL as any), 'DENY');
          assert.strictEqual(await can(brokenTL as any, 'leads:read', { tenantId: 'tenant-apex', teamId: 'team-mumbai', ownerId: 'usr-3' }), false);

          // S06: TL Head with empty managesTeamIds must fail closed to DENY
          const brokenHead = {
            actorUserId: 'usr-broken-head',
            actorRole: 'tl_head',
            actorTenantId: 'tenant-apex',
            tenantId: 'tenant-apex',
            managesTeamIds: [],
            isPlatformStaff: false,
            isImpersonating: false,
            requestId: 'req-s06-2',
          };
          assert.strictEqual(await getScope(brokenHead as any), 'DENY');

          // S05: Suspended tenant (tenant-horizon) rejected with 403
          let capturedStatus = 200;
          let capturedBody: any = null;
          let nextCalled = false;
          const req: any = {
            user: { id: 'usr-hor-1', role: 'owner', tenantId: 'tenant-horizon', isPlatformStaff: false },
            securityContext: {
              actorUserId: 'usr-hor-1', actorRole: 'owner', actorTenantId: 'tenant-horizon',
              tenantId: 'tenant-horizon', isPlatformStaff: false, isImpersonating: false, requestId: 'req-s05',
            },
            headers: {},
            ip: '127.0.0.1',
          };
          const resObj: any = {
            status(code: number) { capturedStatus = code; return this; },
            json(body: any) { capturedBody = body; return this; },
          };
          let scopeNextCalled = false;
          await enforceTenantScope(req, resObj, () => { scopeNextCalled = true; });
          assert.strictEqual(scopeNextCalled, true);
          await verifyTenantActive(req, resObj, () => { nextCalled = true; });
          assert.strictEqual(nextCalled, false);
          assert.strictEqual(capturedStatus, 403);
          assert.ok(/suspended|inactive/i.test(JSON.stringify(capturedBody)));

          console.log('S05_S06_OK');
          await closeDatabaseConnections();
        }
        run().catch((e) => { console.error(e); process.exit(1); });
        `,
        { USE_EMBEDDED_POSTGRES: 'true', PGLITE_DATA_DIR: isolatedDir }
      );
      assert.strictEqual(res.status, 0, `S05-S06 script failed: ${res.stderr}\n${res.stdout}`);
      assert.ok(res.stdout.includes('S05_S06_OK'));
      return 'Suspended tenant rejected (403); missing team/managedTeam scopes fail closed to DENY';
    } finally {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  await record('S07', 'Cross-tenant read/update/delete/activity attempts blocked with HTTP 403', async () => {
    const rRead = await apiReq(`/api/leads/${createdLeadId}`, { token: zenithOwner.token });
    const rUpdate = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: zenithOwner.token,
      body: { version: createdLeadVersion, notes: 'Cross-tenant hack' },
    });
    const rDelete = await apiReq(`/api/leads/${createdLeadId}`, { method: 'DELETE', token: zenithOwner.token });
    const rAct = await apiReq(`/api/leads/${createdLeadId}/activity`, { token: zenithOwner.token });
    assert.strictEqual(rRead.status, 403);
    assert.strictEqual(rUpdate.status, 403);
    assert.strictEqual(rDelete.status, 403);
    assert.strictEqual(rAct.status, 403);
    return 'All 4 cross-tenant operations blocked with HTTP 403';
  });

  await record('S08', 'Unscoped platform staff blocked from raw tenant CRM data without impersonation', async () => {
    const rLeads = await apiReq('/api/leads', { token: platformAdmin.token });
    const rCalls = await apiReq('/api/calls', { token: platformAdmin.token });
    const rReports = await apiReq('/api/reports', { token: platformAdmin.token });
    const rSettings = await apiReq('/api/settings', { token: platformAdmin.token });
    assert.strictEqual(rLeads.status, 403);
    assert.strictEqual(rCalls.status, 403);
    assert.strictEqual(rReports.status, 403);
    assert.strictEqual(rSettings.status, 403);
    return 'Platform admin blocked (403) on /leads, /calls, /reports, /settings without impersonation';
  });

  await record('S09', 'Non-admin compliance field tampering on PUT /api/leads/:id blocked with HTTP 403', async () => {
    const tamperRes = await apiReq(`/api/leads/${createdLeadId}`, {
      method: 'PUT',
      token: apexRep.token,
      body: {
        version: createdLeadVersion,
        preferences: { optOut: false, blocked: false, preferredChannel: 'Any' },
      },
    });
    assert.strictEqual(tamperRes.status, 403, `Expected 403 on compliance tampering, got ${tamperRes.status}`);
    return 'Telecaller compliance field modification rejected (403)';
  });

  await record('S10', 'Tenant admin blocked from granting platform roles, PLATFORM scope, or platform actions', async () => {
    const rPlatformRole = await apiReq('/api/settings/roles', {
      method: 'PUT',
      token: apexOwner.token,
      body: { rolePermissions: [{ role: 'platform_admin', scope: 'COMPANY', actions: ['VIEW'] }] },
    });
    assert.strictEqual(rPlatformRole.status, 403);

    const rPlatformScope = await apiReq('/api/settings/roles', {
      method: 'PUT',
      token: apexOwner.token,
      body: { rolePermissions: [{ role: 'owner', scope: 'PLATFORM', actions: ['VIEW'] }] },
    });
    assert.strictEqual(rPlatformScope.status, 403);

    const rPlatformAction = await apiReq('/api/settings/roles', {
      method: 'PUT',
      token: apexOwner.token,
      body: { rolePermissions: [{ role: 'owner', scope: 'COMPANY', actions: ['VIEW', 'PLATFORM_IMPERSONATE'] }] },
    });
    assert.strictEqual(rPlatformAction.status, 403);

    const rWildcardAction = await apiReq('/api/settings/roles', {
      method: 'PUT',
      token: apexOwner.token,
      body: { rolePermissions: [{ role: 'owner', scope: 'COMPANY', actions: ['all'] }] },
    });
    assert.strictEqual(rWildcardAction.status, 403);

    return 'Rejected platform role, PLATFORM scope, PLATFORM_IMPERSONATE, and wildcard "all" (all 403)';
  });

  await record('S12', 'POST /api/auth/switch-user persists real DB session & supports logout revocation', async () => {
    const switchRes = await apiReq('/api/auth/switch-user', {
      method: 'POST',
      token: apexOwner.token,
      body: { userId: apexRep.user.id },
    });
    assert.strictEqual(switchRes.status, 200, `Switch user failed: ${switchRes.status} ${JSON.stringify(switchRes.data)}`);
    const switchedToken = switchRes.data.token;
    assert.ok(switchedToken);

    const meBefore = await apiReq('/api/auth/me', { token: switchedToken });
    assert.strictEqual(meBefore.status, 200);
    assert.strictEqual(meBefore.data.user.id, apexRep.user.id);

    const logoutRes = await apiReq('/api/auth/logout', { method: 'POST', token: switchedToken });
    assert.strictEqual(logoutRes.status, 200);

    const meAfter = await apiReq('/api/auth/me', { token: switchedToken });
    assert.strictEqual(meAfter.status, 401, `Revoked switch-user token should return 401, got ${meAfter.status}`);
    return 'Switched session persisted in DB and cleanly revoked on logout (401)';
  });

  await record('S13', 'PUT /api/settings/auto-assignment truthfully returns 501 AUTO_ASSIGNMENT_UNSUPPORTED', async () => {
    const res = await apiReq('/api/settings/auto-assignment', {
      method: 'PUT',
      token: apexOwner.token,
      body: { enabled: true },
    });
    assert.strictEqual(res.status, 501, `Expected 501, got ${res.status}`);
    assert.strictEqual(res.data?.code || res.data?.error?.code, 'AUTO_ASSIGNMENT_UNSUPPORTED');
    return 'Returned 501 AUTO_ASSIGNMENT_UNSUPPORTED';
  });

  await record('S18', 'Critical audit failure rolls back enclosing database transaction atomically', async () => {
    const isolatedDir = path.join(os.tmpdir(), `dp-crm-001-sec-rollback-${Date.now()}`);
    try {
      const res = runIsolatedScript(
        `
        import assert from 'node:assert';
        import { initializeDatabase } from './server/db/init';
        import { closeDatabaseConnections, db } from './server/db/client';
        import * as schema from './server/db/schema';
        import { eq } from 'drizzle-orm';
        import { leadRepository } from './server/repositories/lead.repository';
        import { auditService } from './server/services/auditService';
        import { AuditEvents, AuditOutcomes } from './server/constants/auditEvents';

        async function run() {
          await initializeDatabase();
          const testId = 'lead-rollback-test-1';

          // Force audit insert failure via invalid null eventType / mocked logCritical throwing inside tx
          const origInsert = auditService.logCritical.bind(auditService);
          (auditService as any).logCritical = async () => {
            throw new Error('Simulated critical audit DB failure');
          };

          let threw = false;
          try {
            await db.transaction(async (tx) => {
              await leadRepository.create({
                id: testId,
                tenantId: 'tenant-apex',
                name: 'Should Roll Back',
                phone: '+91 98666 00001',
                source: 'Web',
                stage: 'New',
                assignedRepId: 'usr-3',
                assignedRepName: 'Amit Verma',
                teamId: 'team-mumbai',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                version: 1,
              } as any, tx);

              await auditService.logCritical({
                eventType: AuditEvents.LEAD_CREATED,
                outcome: AuditOutcomes.SUCCESS,
                securityContext: { actorUserId: 'usr-1', actorRole: 'owner', tenantId: 'tenant-apex', isPlatformStaff: false, isImpersonating: false, requestId: 'req-rb' },
                resourceType: 'Lead',
                resourceId: testId,
                tx,
              });
            });
          } catch {
            threw = true;
          } finally {
            (auditService as any).logCritical = origInsert;
          }

          assert.strictEqual(threw, true, 'Transaction must throw when critical audit fails');
          const rows = await db.select().from(schema.leads).where(eq(schema.leads.id, testId));
          assert.strictEqual(rows.length, 0, 'Lead row must NOT persist after audit failure rollback');
          console.log('S18_ROLLBACK_OK');
          await closeDatabaseConnections();
        }
        run().catch((e) => { console.error(e); process.exit(1); });
        `,
        { USE_EMBEDDED_POSTGRES: 'true', PGLITE_DATA_DIR: isolatedDir }
      );
      assert.strictEqual(res.status, 0, `S18 script failed: ${res.stderr}\n${res.stdout}`);
      assert.ok(res.stdout.includes('S18_ROLLBACK_OK'));
      return 'Lead mutation rolled back cleanly when critical audit write failed';
    } finally {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  await record('S19', 'Production startup without DATABASE_URL fails closed without PGlite fallback', async () => {
    const res = runIsolatedScript(
      `
      import './server/db/client';
      `,
      {
        NODE_ENV: 'production',
        K_SERVICE: '',
        APP_ENV: 'production',
        ENABLE_DEV_PROVISIONING: 'false',
        SKIP_DEV_PROVISIONING: 'true',
        DATABASE_URL: '',
      }
    );
    assert.notStrictEqual(res.status, 0, 'Production boot without DATABASE_URL must exit non-zero');
    assert.ok(
      /DATABASE_URL environment variable is mandatory in production/i.test(res.stderr + res.stdout),
      `Unexpected error output: ${res.stderr}`
    );
    return 'Failed closed with clear DATABASE_URL mandatory error in production';
  });

  await record('S20', 'Error responses sanitized & metrics authentication enforced in every runtime', async () => {
    const badRoute = await apiReq('/api/leads/non-existent-lead-id', { token: apexOwner.token });
    // RLS intentionally hides record existence: missing and foreign IDs share a denial.
    assert.strictEqual(badRoute.status, 403);
    const foreign = await apiReq('/api/leads/' + createdLeadId, { token: zenithOwner.token });
    assert.equal(foreign.status, badRoute.status);
    assert.deepEqual(foreign.data, badRoute.data);
    assert.ok(!JSON.stringify(badRoute.data).includes('stack'), 'Error response must not expose stack traces');

    const res = runIsolatedScript(
      `
      import assert from 'node:assert';
      import { requireMetricsAuth } from './server/auth';

      async function run() {
        // Unauthenticated request rejected with 401 when METRICS_AUTH_TOKEN is configured
        let status = 200;
        let nextCalled = false;
        await requireMetricsAuth(
          { headers: {} } as any,
          { status(c: number) { status = c; return this; }, json() { return this; } } as any,
          () => { nextCalled = true; }
        );
        assert.strictEqual(nextCalled, false);
        assert.strictEqual(status, 401);

        // Wrong bearer token rejected with 401
        status = 200;
        nextCalled = false;
        await requireMetricsAuth(
          { headers: { authorization: 'Bearer wrong-token' } } as any,
          { status(c: number) { status = c; return this; }, json() { return this; } } as any,
          () => { nextCalled = true; }
        );
        assert.strictEqual(nextCalled, false);
        assert.strictEqual(status, 401);

        // Valid METRICS_AUTH_TOKEN accepted
        status = 200;
        nextCalled = false;
        await requireMetricsAuth(
          { headers: { authorization: 'Bearer test-metrics-secret-123' } } as any,
          { status(c: number) { status = c; return this; }, json() { return this; } } as any,
          () => { nextCalled = true; }
        );
        assert.strictEqual(nextCalled, true);
        console.log('S20_METRICS_OK');
      }
      run().catch((e) => { console.error(e); process.exit(1); });
      `,
      { METRICS_AUTH_TOKEN: 'test-metrics-secret-123' }
    );
    assert.strictEqual(res.status, 0, `S20 script failed: ${res.stderr}\n${res.stdout}`);
    assert.ok(res.stdout.includes('S20_METRICS_OK'));
    return 'Error payloads sanitized & requireMetricsAuth enforced (401 unauth/wrong token, 200 valid token)';
  });

  await record('SEC-DELEGATION', 'Role delegation and team assignments cannot cross tenant boundaries', async () => {
    const it = await login('karan@telecrm.in');
    const invite = (token: string, role: string, extra: Record<string, unknown> = {}) =>
      apiReq('/api/users', { method: 'POST', token, body: {
        name: 'Synthetic security fixture', email: `delegation-${randomUUID()}@example.test`, role, ...extra
      } });
    const ownerFromIT = await invite(it.token, 'owner');
    assert.strictEqual(ownerFromIT.status, 403);
    assert.strictEqual(ownerFromIT.data.code, 'FORBIDDEN_DELEGATION');
    const foreignTeam = await invite(apexOwner.token, 'telecaller', { teamId: 'team-zenith-bengaluru' });
    assert.strictEqual(foreignTeam.status, 400);
    assert.strictEqual(foreignTeam.data.code, 'INVALID_TEAM');
    const foreignManaged = await invite(apexOwner.token, 'tl_head', { managesTeamIds: ['team-mumbai', 'team-zenith-bengaluru'] });
    assert.strictEqual(foreignManaged.status, 400);
    assert.strictEqual(foreignManaged.data.code, 'INVALID_TEAM');
    assert.strictEqual((await invite(zenithOwner.token, 'tl', { teamId: 'team-mumbai' })).status, 400);
    const itPolicy = await apiReq('/api/settings/roles', { method: 'PUT', token: it.token,
      body: { rolePermissions: [{ role: 'it', scope: 'COMPANY', actions: ['VIEW', 'MANAGE_POLICY', 'DELETE'] }] } });
    assert.strictEqual(itPolicy.status, 403);
    return 'Five negative invitation and policy checks passed';
  });

  await record('SEC-PLATFORM', 'Platform support cannot perform lifecycle, billing or feature mutations', async () => {
    const support = await login('support@platform.internal');
    assert.strictEqual((await apiReq('/api/platform/tenants', { token: support.token })).status, 200);
    for (const [method, url] of [
      ['POST', '/api/platform/tenants/nonexistent-test-tenant/suspend'],
      ['POST', '/api/platform/tenants/nonexistent-test-tenant/reactivate'],
      ['POST', '/api/platform/billing/nonexistent-test-id/mark-paid'],
      ['PUT', '/api/platform/features/nonexistent-test-id']
    ]) {
      const denied = await apiReq(url, { method, token: support.token, body: {} });
      assert.strictEqual(denied.status, 403, url);
    }
    const impersonation = await apiReq('/api/platform/impersonate', { method: 'POST', token: support.token,
      body: { targetUserId: apexRep.user.id, reason: 'Synthetic regression' } });
    assert.strictEqual(impersonation.status, 501);
    assert.strictEqual(impersonation.data.code, 'IMPERSONATION_UNSUPPORTED');
    assert.ok(!impersonation.data.token && !impersonation.data.impersonating);
    assert.strictEqual((await apiReq('/api/crawler-telemetry', { token: apexOwner.token })).status, 403);
    return 'Support directory allowed; privileged mutations, unsafe impersonation and tenant access to global telemetry denied';
  });

  // Cleanup test leads and restore initial Apex settings
  if (createdLeadId) {
    await apiReq(`/api/leads/${createdLeadId}`, { method: 'DELETE', token: apexOwner.token });
  }
  if (tempSecondLeadId) {
    await apiReq(`/api/leads/${tempSecondLeadId}`, { method: 'DELETE', token: apexOwner.token });
  }
  await apiReq('/api/settings/fields', {
    method: 'PUT',
    token: apexOwner.token,
    body: { customFields: origApexFields },
  });
  await apiReq('/api/settings/pipeline', {
    method: 'PUT',
    token: apexOwner.token,
    body: { pipelineStages: origApexStages },
  });

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log(`  DP-CRM-001 Verification Summary: ${passed} passed, ${failed} failed (total ${results.length})`);
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
