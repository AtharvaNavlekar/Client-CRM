import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseMajorToMinorUnits } from '../src/components/loanProducts/loanProductFormatters';
import {
  CONNECTED_CALL_OUTCOMES,
  computeDashboardSummary,
  normalizeStageCategory,
  resolveDashboardPeriod,
} from '../src/utils/dashboardMetrics';
import { fetchAllPages, parsePaginationHeaders, pollJobUntilDone } from '../src/services/api';
import { ALLOWED_LEAD_SOURCES, normalizeImportSource } from '../src/components/pipeline/BulkImportModal';
import type { Call, Lead, Message, User } from '../src/types';

const readSrc = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

test('4A: LeadProfileView uses valid LeadFieldPermissions keys and FieldAccessLevel values', () => {
  const leadProfile = readSrc('src/components/leads/LeadProfileView.tsx');
  const authCtx = readSrc('src/context/AuthContext.tsx');

  assert.equal(leadProfile.includes("getFieldAccess('dealValue')"), false, 'Must not reference nonexistent dealValue key');
  assert.equal(leadProfile.includes("=== 'read_only'"), false, 'Must not reference invalid read_only enum');
  assert.equal(leadProfile.includes("=== 'editable'"), false, 'Must not reference invalid editable enum');

  assert.equal(leadProfile.includes("getFieldAccess('value')"), true);
  assert.equal(leadProfile.includes("notesAccess === 'edit'"), true);
  assert.equal(leadProfile.includes("valueAccess === 'view'"), true);

  // Overview card must also gate lead.value when hidden/masked
  const maskedMatches = leadProfile.match(/valueAccess === 'hidden' \|\| valueAccess === 'masked' \? 'Restricted' : formatCurrency\(lead\.value\)/g) ?? [];
  assert.equal(maskedMatches.length >= 2, true, 'Header and Overview cards must both gate lead.value');

  assert.equal(
    authCtx.includes('getFieldAccess = useCallback((field: keyof LeadFieldPermissions): FieldAccessLevel'),
    true,
    'AuthContext getFieldAccess must be typed against keyof LeadFieldPermissions'
  );
});

test('4B: parsePaginationHeaders, fetchAllPages, and pollJobUntilDone handle boundaries cleanly', async () => {
  const h1 = new Headers({
    'X-Total-Count': '450',
    'X-Limit': '200',
    'X-Offset': '0',
    'X-Has-More': 'true',
  });
  assert.deepEqual(parsePaginationHeaders(h1, 200), {
    total: 450,
    limit: 200,
    offset: 0,
    hasMore: true,
  });

  // Fallback inference when X-Has-More is omitted
  const h2 = new Headers({ 'X-Total-Count': '300', 'X-Offset': '200' });
  assert.equal(parsePaginationHeaders(h2, 100).hasMore, false);
  const h3 = new Headers({ 'X-Total-Count': '301', 'X-Offset': '200' });
  assert.equal(parsePaginationHeaders(h3, 100).hasMore, true);

  // Missing headers default safely
  assert.deepEqual(parsePaginationHeaders(new Headers(), 10), {
    total: null,
    limit: null,
    offset: null,
    hasMore: false,
  });

  // Multi-page iteration across 3 pages (250 items total)
  const calls: Array<{ limit: number; offset: number }> = [];
  const multi = await fetchAllPages(
    async ({ limit, offset }) => {
      calls.push({ limit, offset });
      const total = 250;
      const count = Math.max(0, Math.min(limit, total - offset));
      const items = Array.from({ length: count }, (_, i) => offset + i);
      return {
        items,
        pagination: { total, limit, offset, hasMore: offset + count < total },
      };
    },
    { pageSize: 100, maxPages: 10 }
  );
  assert.equal(multi.truncated, false);
  assert.equal(multi.total, 250);
  assert.equal(multi.items.length, 250);
  assert.deepEqual(calls, [
    { limit: 100, offset: 0 },
    { limit: 100, offset: 100 },
    { limit: 100, offset: 200 },
  ]);

  // Safety ceiling sets truncated: true
  const capped = await fetchAllPages(
    async ({ limit, offset }) => ({
      items: Array.from({ length: limit }, (_, i) => offset + i),
      pagination: { total: 1000, limit, offset, hasMore: true },
    }),
    { pageSize: 50, maxPages: 2 }
  );
  assert.equal(capped.truncated, true);
  assert.equal(capped.items.length, 100);

  // pollJobUntilDone resolves on COMPLETED
  let polls = 0;
  const completed = await pollJobUntilDone(
    async () => {
      polls += 1;
      return polls < 3
        ? { status: 'PROCESSING' }
        : { status: 'COMPLETED', resultMetadata: { deliverySupported: false } };
    },
    'job-1',
    { intervalMs: 0, maxAttempts: 5 }
  );
  assert.equal(completed.status, 'COMPLETED');
  assert.equal(completed.resultMetadata?.deliverySupported, false);
  assert.equal(polls, 3);

  // pollJobUntilDone rejects on FAILED with server message
  await assert.rejects(
    () =>
      pollJobUntilDone(
        async () => ({ status: 'FAILED', errorDetails: { message: 'Lead ownership conflict' } }),
        'job-2',
        { intervalMs: 0, maxAttempts: 3 }
      ),
    /Lead ownership conflict/
  );

  // pollJobUntilDone rejects on timeout
  await assert.rejects(
    () => pollJobUntilDone(async () => ({ status: 'QUEUED' }), 'job-3', { intervalMs: 0, maxAttempts: 2 }),
    /still processing/i
  );
});

test('4B & 4C: App, LeadsListView, and ReportsView enforce honest exports, bulk edit, and error handling', () => {
  const app = readSrc('src/App.tsx');
  const leadsList = readSrc('src/components/leads/LeadsListView.tsx');
  const reports = readSrc('src/components/reports/ReportsView.tsx');

  // App.tsx uses Promise.allSettled + fetchAllPages + pollJobUntilDone, no swallowing catches
  assert.equal(app.includes('Promise.allSettled'), true);
  assert.equal(app.includes('fetchAllPages'), true);
  assert.equal(app.includes('pollJobUntilDone'), true);
  assert.equal(app.includes('getLeads().catch(() => [])'), false);
  assert.equal(app.includes('getCalls().catch(() => [])'), false);
  assert.equal(app.includes('setTimeout(() => loadCrmData()'), false);

  // LeadsListView.tsx has no un-audited client Blob CSV export
  assert.equal(leadsList.includes("type: 'text/csv"), false, 'Must remove un-audited client Blob CSV export');
  assert.equal(leadsList.includes('api.exportLeads'), true);
  assert.equal(leadsList.includes('deliverySupported === false'), true);

  // Bulk Edit disables unsupported priority stars and requires stage or assignee
  assert.equal(leadsList.includes('updates.customFields = { rating: bulkRating }'), false);
  assert.equal(leadsList.includes('Bulk priority rating is not supported yet'), true);
  assert.equal(leadsList.includes('!bulkStatus && !bulkAssignee'), true);

  // ReportsView handles errors with Retry and explicit null whatsappDeliveryRate
  assert.equal(reports.includes('Failed to Load Reports'), true);
  assert.equal(reports.includes('onClick={fetchReports}'), true);
  assert.equal(reports.includes('stats.whatsappDeliveryRate === null'), true);
  assert.equal(reports.includes('No outbound WhatsApp messages'), true);
});

test('4D: parseMajorToMinorUnits validates comma grouping strictly', () => {
  // Valid ungrouped, international, and Indian formats
  assert.equal(parseMajorToMinorUnits('100'), 10_000);
  assert.equal(parseMajorToMinorUnits('1050.50'), 105_050);
  assert.equal(parseMajorToMinorUnits('1,000'), 100_000);
  assert.equal(parseMajorToMinorUnits('1,000,000.50'), 100_000_050);
  assert.equal(parseMajorToMinorUnits('10,00,000.50'), 100_000_050);
  assert.equal(parseMajorToMinorUnits('1,00,000'), 10_000_000);
  assert.equal(parseMajorToMinorUnits('25,00,000.50'), 250_000_050);

  // Malformed comma grouping must be rejected
  for (const invalid of ['10,50', '1,23', '1,,000', '1000,', ',100', '1,0000', '12,345,67', '-1,000', '1,000.999']) {
    assert.equal(parseMajorToMinorUnits(invalid), null, `Expected "${invalid}" to be rejected`);
  }
});

test('4D: normalizeImportSource and BulkImportModal industry mapping align preview and payload', () => {
  assert.deepEqual([...ALLOWED_LEAD_SOURCES], [
    'Website',
    'WhatsApp',
    'Facebook',
    'Google Ads',
    'IndiaMART',
    'Manual',
  ]);
  assert.deepEqual(normalizeImportSource('IndiaMART'), { source: 'IndiaMART', defaulted: false });
  assert.deepEqual(normalizeImportSource('whatsapp'), { source: 'WhatsApp', defaulted: false });
  assert.deepEqual(normalizeImportSource(''), { source: 'Manual', defaulted: false });
  assert.deepEqual(normalizeImportSource('Referral'), { source: 'Manual', defaulted: true });

  const modalSrc = readSrc('src/components/pipeline/BulkImportModal.tsx');
  assert.equal(modalSrc.includes('industryCol'), true);
  assert.equal(modalSrc.includes('industry,'), true);
  assert.equal(modalSrc.includes('will be imported as <strong>Manual</strong>'), true);
});

test('4D: resolveDashboardPeriod rejects future custom startDate and attributes outbound msg.repId accurately', () => {
  const now = new Date('2026-12-18T12:00:00.000Z'); // IST 2026-12-18 17:30
  const futureStart = resolveDashboardPeriod('custom', {
    now,
    timezone: 'Asia/Kolkata',
    customStartDate: '2026-12-19',
    customEndDate: '2026-12-20',
  });
  assert.equal(futureStart.ok, false);
  if (!futureStart.ok) {
    assert.match(futureStart.error, /future/i);
  }

  const todayAllowed = resolveDashboardPeriod('custom', {
    now,
    timezone: 'Asia/Kolkata',
    customStartDate: '2026-12-18',
    customEndDate: '2026-12-18',
  });
  assert.equal(todayAllowed.ok, true);

  // Connected outcomes exclude non-connected statuses
  assert.equal(CONNECTED_CALL_OUTCOMES.has('connected'), true);
  assert.equal(CONNECTED_CALL_OUTCOMES.has('interested'), true);
  assert.equal(CONNECTED_CALL_OUTCOMES.has('no answer'), false);
  assert.equal(CONNECTED_CALL_OUTCOMES.has('busy'), false);
  assert.equal(CONNECTED_CALL_OUTCOMES.has('missed'), false);

  // Stage normalization handles finance aliases
  assert.equal(normalizeStageCategory('Disbursed'), 'won');
  assert.equal(normalizeStageCategory('Closed Won'), 'won');
  assert.equal(normalizeStageCategory('Closed Lost'), 'lost');
  assert.equal(normalizeStageCategory('Rejected'), 'lost');
  assert.equal(normalizeStageCategory('New'), 'active');

  // Outbound message attributed to msg.repId even after lead reassigned to rep-b
  const users: User[] = [
    { id: 'rep-a', name: 'Rep A', email: 'a@example.test', role: 'telecaller' },
    { id: 'rep-b', name: 'Rep B', email: 'b@example.test', role: 'telecaller' },
  ];
  const leads: Lead[] = [
    {
      id: 'lead-1',
      name: 'Client One',
      phone: '+919999900001',
      source: 'Website',
      stage: 'New',
      assignedRepId: 'rep-b',
      assignedRepName: 'Rep B',
      value: 500000,
      notes: '',
      createdDate: '2026-12-10T10:00:00.000Z',
    },
  ];
  const calls: Call[] = [];
  const messages: Message[] = [
    {
      id: 'msg-1',
      leadId: 'lead-1',
      repId: 'rep-a',
      direction: 'outbound',
      text: 'Hello',
      timestamp: '2026-12-18T08:00:00.000Z',
      deliveryStatus: 'Delivered',
    },
    {
      id: 'msg-2',
      leadId: 'lead-1',
      // No repId -> falls back to current lead owner (rep-b)
      direction: 'outbound',
      text: 'Follow up',
      timestamp: '2026-12-18T09:00:00.000Z',
      deliveryStatus: 'Delivered',
    },
  ];

  const periodResult = resolveDashboardPeriod('last_7_days', {
    now,
    timezone: 'Asia/Kolkata',
  });
  if (periodResult.ok !== true) throw new Error(periodResult.error);

  const summary = computeDashboardSummary({
    tenantId: 't-1',
    tenantName: 'Test Tenant',
    timezone: 'Asia/Kolkata',
    actorRole: 'owner',
    actorScope: 'COMPANY',
    actorUserId: 'rep-a',
    actorName: 'Rep A',
    period: periodResult.range,
    now,
    leads,
    calls,
    messages,
    tickets: [],
    users,
    teamsCount: 1,
    pipelineStages: [],
    customFieldsCount: 0,
    complianceRules: null,
    loanProductsCounts: null,
    recentAuditEventsCount: null,
  });

  const repA = summary.teamPerformance.rows.find((r) => r.repId === 'rep-a');
  const repB = summary.teamPerformance.rows.find((r) => r.repId === 'rep-b');
  assert.equal(repA?.messagesOutboundInPeriod, 1, 'msg with explicit repId=rep-a must stay attributed to rep-a');
  assert.equal(repB?.messagesOutboundInPeriod, 1, 'msg without repId must fall back to current lead owner rep-b');

  // Verify LeaderboardView & LeadsListView align with shared helpers
  const leaderboard = readSrc('src/components/leaderboard/LeaderboardView.tsx');
  assert.equal(leaderboard.includes('CONNECTED_CALL_OUTCOMES.has('), true);
  assert.equal(leaderboard.includes("normalizeStageCategory(l.stage) !== 'won'"), true);
  assert.equal(leaderboard.includes('periodCutoff'), true);

  const leadsList = readSrc('src/components/leads/LeadsListView.tsx');
  assert.equal(leadsList.includes("normalizeStageCategory(lead.stage) !== 'active'"), true);
  assert.equal(leadsList.includes('contactedLeadIds.has('), true);
});
