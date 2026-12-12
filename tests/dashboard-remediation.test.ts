import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, type Browser, type Page } from 'playwright';
import {
  buildMetricComparison,
  computeDashboardSummary,
  formatDurationCompact,
  formatInrCompact,
  resolveDashboardPeriod,
  type DashboardPeriodId,
  type DashboardSummaryResponse,
} from '../src/utils/dashboardMetrics';
import type { Call, Lead, Message, PipelineStageConfig, Ticket, User } from '../src/types';

const require = createRequire(import.meta.url);
const AXE_SCRIPT_PATH = require.resolve('axe-core/axe.min.js');

const BASE_URL = (process.env.TEST_BASE_URL || process.env.TEST_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const DEMO_PASSWORD = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

function resolveChromiumExecutable(): string | undefined {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) return defaultPath;
  const fallbackCandidates = [
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  ];
  for (const candidate of fallbackCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function loginApi(email: string, password = DEMO_PASSWORD): Promise<{ token: string; status: number; body: any }> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  return { token: String(body?.token || ''), status: res.status, body };
}

async function fetchSummaryApi(query: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}/api/dashboard/summary${query}`, { headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body };
}

async function loginPage(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email-input').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#login-email-input').fill(email);
  await page.locator('#login-password-input').fill(password);
  await page.locator('#btn-login-submit').click();
  await page.locator('#app-sidebar').waitFor({ state: 'visible', timeout: 15000 });
}

async function signOutPage(page: Page) {
  const menuBtn = page.getByRole('button', { name: 'User account and role menu' });
  await menuBtn.waitFor({ state: 'visible', timeout: 10000 });
  await menuBtn.click();
  const signOutBtn = page.getByRole('menuitem', { name: 'Sign Out', exact: true });
  await signOutBtn.waitFor({ state: 'visible', timeout: 5000 });
  await signOutBtn.click();
  await page.locator('#login-email-input').waitFor({ state: 'visible', timeout: 10000 });
}

async function setTheme(page: Page, target: 'light' | 'dark') {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  if ((target === 'dark' && !isDark) || (target === 'light' && isDark)) {
    await page.locator('#btn-theme-toggle').click();
    await page.waitForTimeout(150);
  }
}

async function runAxeOnPage(page: Page) {
  const hasAxe = await page.evaluate(() => Boolean((window as any).axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_SCRIPT_PATH });
  }
  return page.evaluate(async () => {
    const axe = (window as any).axe;
    return axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });
  });
}

async function main() {
  console.log('\n=== DP-UX-015 Enterprise Dashboard Decision Architecture & UX Remediation Suite ===\n');
  let passed = 0;

  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  };

  // ===========================================================================
  // PART 1: Pure Unit Tests — Period Architecture, Metric Honesty & Reconciliation
  // ===========================================================================
  console.log('[PART 1] Pure Dashboard Metric Engine Unit Tests');

  await test('U1. All 8 reporting periods resolve deterministically in tenant timezone and validate custom bounds', () => {
    const fixedNow = new Date('2026-12-11T09:30:00.000Z'); // 15:00 IST on 2026-12-11
    const presetIds: DashboardPeriodId[] = [
      'today',
      'yesterday',
      'last_7_days',
      'last_30_days',
      'this_month',
      'previous_month',
      'this_quarter',
    ];
    for (const id of presetIds) {
      const r = resolveDashboardPeriod(id, { now: fixedNow, timezone: 'Asia/Kolkata' });
      assert.equal(r.ok, true, `Period ${id} must resolve`);
      if (r.ok) {
        assert.equal(r.range.timezone, 'Asia/Kolkata');
        assert.ok(Date.parse(r.range.startIso) <= Date.parse(r.range.endIso));
        assert.ok(Date.parse(r.range.previousEndIso) < Date.parse(r.range.startIso));
      }
    }

    const prevMonth = resolveDashboardPeriod('previous_month', { now: fixedNow, timezone: 'Asia/Kolkata' });
    assert.equal(prevMonth.ok, true);
    if (prevMonth.ok) {
      assert.equal(prevMonth.range.startDateKey, '2026-11-01');
      assert.equal(prevMonth.range.endDateKey, '2026-11-30');
      assert.equal(prevMonth.range.dayCount, 30);
    }

    const validCustom = resolveDashboardPeriod('custom', {
      now: fixedNow,
      timezone: 'Asia/Kolkata',
      customStartDate: '2026-11-01',
      customEndDate: '2026-11-15',
    });
    assert.equal(validCustom.ok, true);
    if (validCustom.ok) {
      assert.equal(validCustom.range.dayCount, 15);
    }

    const inverted = resolveDashboardPeriod('custom', {
      now: fixedNow,
      customStartDate: '2026-12-10',
      customEndDate: '2026-12-01',
    });
    assert.equal(inverted.ok, false);

    const tooWide = resolveDashboardPeriod('custom', {
      now: fixedNow,
      customStartDate: '2025-01-01',
      customEndDate: '2026-12-11',
    });
    assert.equal(tooWide.ok, false);

    const badCalendar = resolveDashboardPeriod('custom', {
      now: fixedNow,
      customStartDate: '2026-02-30',
      customEndDate: '2026-03-01',
    });
    assert.equal(badCalendar.ok, false);
  });

  await test('U2. INR compact formatter preserves exact underlying value and handles invalid/missing numbers honestly', () => {
    const cr = formatInrCompact(12_500_000);
    assert.equal(cr.compact, '₹1.25 Cr');
    assert.equal(cr.exact, '₹1,25,00,000');
    assert.equal(cr.isValid, true);

    const lakh = formatInrCompact(850_000);
    assert.equal(lakh.compact, '₹8.50 L');
    assert.equal(lakh.exact, '₹8,50,000');

    const small = formatInrCompact(45_000);
    assert.equal(small.compact, '₹45,000');
    assert.equal(small.exact, '₹45,000');

    const missing = formatInrCompact(null);
    assert.equal(missing.isValid, false);
    assert.equal(missing.compact, 'Unavailable');

    assert.equal(formatDurationCompact(3665), '1h 1m');
    assert.equal(formatDurationCompact(125), '2m 5s');
    assert.equal(formatDurationCompact(42), '42s');
  });

  await test('U3. Period-over-period comparisons handle insufficient history, zero prior baseline, no activity, and true deltas without fabrication', () => {
    const prevEnd = Date.parse('2026-12-04T18:29:59.999Z');
    const afterPrevEnd = Date.parse('2026-12-05T10:00:00.000Z');
    const beforePrevEnd = Date.parse('2026-11-01T10:00:00.000Z');

    const insufficient = buildMetricComparison(5, 0, afterPrevEnd, prevEnd);
    assert.equal(insufficient.status, 'insufficient_history');
    assert.equal(insufficient.percentChange, null);

    const noActivity = buildMetricComparison(0, 0, beforePrevEnd, prevEnd);
    assert.equal(noActivity.status, 'no_activity');
    assert.equal(noActivity.percentChange, null);

    const zeroPrior = buildMetricComparison(4, 0, beforePrevEnd, prevEnd);
    assert.equal(zeroPrior.status, 'zero_prior_baseline');
    assert.equal(zeroPrior.percentChange, null);

    const comparable = buildMetricComparison(12, 8, beforePrevEnd, prevEnd);
    assert.equal(comparable.status, 'comparable');
    assert.equal(comparable.percentChange, 50);
    assert.equal(comparable.label, '+50% vs prior period');
  });

  await test('U4. Pipeline stage reconciliation, open vs won/lost separation, honest follow-up states, and non-conflated Calls vs Won metrics', () => {
    const fixedNow = new Date('2026-12-11T09:00:00.000Z');
    const rangeRes = resolveDashboardPeriod('last_7_days', { now: fixedNow, timezone: 'Asia/Kolkata' });
    assert.equal(rangeRes.ok, true);
    if (!rangeRes.ok) return;

    const stages: PipelineStageConfig[] = [
      { id: 'New', title: 'New', order: 1, color: 'text-sky-700', dotBg: 'bg-sky-600' },
      { id: 'Negotiation', title: 'Negotiation', order: 2, color: 'text-violet-700', dotBg: 'bg-violet-600' },
      { id: 'Won', title: 'Won', order: 3, color: 'text-emerald-700', dotBg: 'bg-emerald-600' },
      { id: 'Lost', title: 'Lost', order: 4, color: 'text-slate-600', dotBg: 'bg-slate-500' },
    ];

    const leads: Lead[] = [
      {
        id: 'l-1',
        name: 'Active New Lead',
        phone: '+91 9800000001',
        stage: 'New',
        source: 'Website',
        value: 500_000,
        assignedRepId: 'u-rep',
        assignedRepName: 'Rep One',
        createdDate: '2026-12-10T08:00:00.000Z',
        updatedAt: '2026-12-10T08:00:00.000Z',
        notes: 'Initial inquiry',
        callbackReminder: '2026-12-09T09:00:00.000Z', // overdue
      },
      {
        id: 'l-2',
        name: 'Unassigned Negotiation',
        phone: '+91 9800000002',
        stage: 'Negotiation',
        source: 'WhatsApp',
        value: 1_500_000,
        assignedRepId: '',
        assignedRepName: 'Unassigned',
        createdDate: '2026-12-09T08:00:00.000Z',
        updatedAt: '2026-12-09T08:00:00.000Z',
        notes: 'Negotiating rate',
        callbackReminder: '2026-12-11T12:00:00.000Z', // due today
      },
      {
        id: 'l-3',
        name: 'Won Deal',
        phone: '+91 9800000003',
        stage: 'Won',
        source: 'Manual',
        value: 8_500_000,
        assignedRepId: 'u-rep',
        assignedRepName: 'Rep One',
        createdDate: '2026-11-20T08:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
        notes: 'Closed won',
      },
      {
        id: 'l-4',
        name: 'Lost Deal',
        phone: '+91 9800000004',
        stage: 'Lost',
        source: 'Google Ads',
        value: 900_000,
        assignedRepId: 'u-rep',
        assignedRepName: 'Rep One',
        createdDate: '2026-11-18T08:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        notes: 'Closed lost',
      },
    ];

    const users: User[] = [
      { id: 'u-rep', name: 'Rep One', email: 'rep@test.in', role: 'telecaller', avatar: 'RO', teamId: 't-1' },
    ];

    const calls: Call[] = []; // Zero calls completed even though Won value is 85L!
    const messages: Message[] = [];
    const tickets: Ticket[] = [];

    const summary = computeDashboardSummary({
      tenantId: 'tenant-test',
      tenantName: 'Test Org',
      timezone: 'Asia/Kolkata',
      actorRole: 'owner',
      actorScope: 'COMPANY',
      actorUserId: 'u-owner',
      actorName: 'Owner',
      period: rangeRes.range,
      now: fixedNow,
      leads,
      calls,
      messages,
      tickets,
      users,
      teamsCount: 1,
      pipelineStages: stages,
      customFieldsCount: 2,
      complianceRules: null,
      loanProductsCounts: { active: 3, inactive: 1 },
      recentAuditEventsCount: 12,
    });

    // Pipeline stage counts reconcile 100% with totalLeads
    const stageSum = summary.pipeline.stages.reduce((s, st) => s + st.count, 0);
    assert.equal(stageSum, summary.snapshots.totalLeads);
    assert.equal(summary.pipeline.reconciledTotal, 4);
    assert.equal(summary.pipeline.activeCount, 2);
    assert.equal(summary.pipeline.wonCount, 1);
    assert.equal(summary.pipeline.lostCount, 1);
    // Open pipeline value strictly excludes Won (85L) and Lost (9L)
    assert.equal(summary.snapshots.openPipelineValueInr, 2_000_000);
    // Calls completed is 0 and separated cleanly from wonOpportunity (85L)
    assert.equal(summary.periodMetrics.callsCompleted.value, 0);
    assert.equal(summary.periodMetrics.connectedCalls.connectRatePct, null);
    assert.equal(summary.periodMetrics.wonOpportunity.valueInr, 8_500_000);
    // Follow-up status accurately reflects overdue
    assert.equal(summary.snapshots.followUps.status, 'overdue');
    assert.equal(summary.snapshots.followUps.overdueCount, 1);
    assert.equal(summary.snapshots.followUps.dueTodayCount, 1);
    // Disclosures are explicit and honest
    assert.equal(summary.disclosures.recognizedRevenue.status, 'unavailable');
    assert.equal(summary.disclosures.salesTargets.status, 'unconfigured');

    // Empty schedule produces none_scheduled (never "All callbacks on track")
    const emptyScheduleSummary = computeDashboardSummary({
      tenantId: 'tenant-test',
      tenantName: 'Test Org',
      timezone: 'Asia/Kolkata',
      actorRole: 'telecaller',
      actorScope: 'SELF',
      actorUserId: 'u-rep',
      actorName: 'Rep One',
      period: rangeRes.range,
      now: fixedNow,
      leads: [
        { ...leads[0], callbackReminder: undefined },
      ],
      calls: [],
      messages: [],
      tickets: [],
      users,
      teamsCount: 1,
      pipelineStages: stages,
      customFieldsCount: 0,
      complianceRules: null,
      loanProductsCounts: null,
      recentAuditEventsCount: null,
    });
    assert.equal(emptyScheduleSummary.snapshots.followUps.status, 'none_scheduled');
  });

  // ===========================================================================
  // PART 2: Live Backend API Tests — Auth, Input Validation, RBAC & Tenant Isolation
  // ===========================================================================
  console.log('\n[PART 2] Live Backend API Tests (/api/dashboard/summary)');

  await test('API1. Rejects unauthenticated requests with 401 and sets Cache-Control: no-store on authorized responses', async () => {
    const unauth = await fetchSummaryApi('?period=last_7_days');
    assert.equal(unauth.status, 401);

    const ownerAuth = await loginApi('rahul@telecrm.in');
    assert.equal(ownerAuth.status, 200);
    const res = await fetchSummaryApi('?period=last_7_days', ownerAuth.token);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /no-store/i);
    const data = res.body as DashboardSummaryResponse;
    assert.equal(data.workspace.actorRole, 'owner');
    assert.equal(data.workspace.actorScope, 'COMPANY');
    assert.equal(typeof data.operationsReadiness.recentAuditEventsCount, 'number');
  });

  await test('API2. Strictly rejects malformed periods, unknown query params, inverted custom ranges, and >366d custom ranges with 400', async () => {
    const ownerAuth = await loginApi('rahul@telecrm.in');
    assert.equal(ownerAuth.status, 200);

    const badPeriod = await fetchSummaryApi('?period=all_time', ownerAuth.token);
    assert.equal(badPeriod.status, 400);

    const extraParam = await fetchSummaryApi('?period=today&tenantId=tenant-zenith', ownerAuth.token);
    assert.equal(extraParam.status, 400);

    const invertedCustom = await fetchSummaryApi('?period=custom&startDate=2026-12-10&endDate=2026-12-01', ownerAuth.token);
    assert.equal(invertedCustom.status, 400);

    const tooWideCustom = await fetchSummaryApi('?period=custom&startDate=2024-01-01&endDate=2026-12-10', ownerAuth.token);
    assert.equal(tooWideCustom.status, 400);

    const validCustom = await fetchSummaryApi('?period=custom&startDate=2026-12-01&endDate=2026-12-10', ownerAuth.token);
    assert.equal(validCustom.status, 200);
    assert.equal(validCustom.body.period.dayCount, 10);
  });

  await test('API3. Enforces RBAC scopes across telecaller (SELF), tl (TEAM), tl_head (ALL_TEAMS), owner (COMPANY) and denies non-impersonating platform_admin', async () => {
    const ownerAuth = await loginApi('rahul@telecrm.in');
    const tlHeadAuth = await loginApi('ananya@telecrm.in');
    const tlAuth = await loginApi('priya@telecrm.in');
    const telecallerAuth = await loginApi('amit@telecrm.in');
    const platformAuth = await loginApi('admin@platform.internal');
    assert.equal(platformAuth.status, 200);

    const [ownerRes, tlHeadRes, tlRes, tcRes, platRes] = await Promise.all([
      fetchSummaryApi('?period=last_30_days', ownerAuth.token),
      fetchSummaryApi('?period=last_30_days', tlHeadAuth.token),
      fetchSummaryApi('?period=last_30_days', tlAuth.token),
      fetchSummaryApi('?period=last_30_days', telecallerAuth.token),
      fetchSummaryApi('?period=last_30_days', platformAuth.token),
    ]);

    assert.equal(ownerRes.status, 200);
    assert.equal(tlHeadRes.status, 200);
    assert.equal(tlRes.status, 200);
    assert.equal(tcRes.status, 200);
    // Platform admin without active impersonation must be denied tenant raw data
    assert.equal(platRes.status, 403);

    const ownerSummary = ownerRes.body as DashboardSummaryResponse;
    const tlHeadSummary = tlHeadRes.body as DashboardSummaryResponse;
    const tlSummary = tlRes.body as DashboardSummaryResponse;
    const tcSummary = tcRes.body as DashboardSummaryResponse;

    assert.equal(tcSummary.workspace.actorScope, 'SELF');
    assert.equal(tlSummary.workspace.actorScope, 'TEAM');
    assert.equal(tlHeadSummary.workspace.actorScope, 'ALL_TEAMS');
    assert.equal(ownerSummary.workspace.actorScope, 'COMPANY');

    // Monotonic RBAC scoping: SELF <= TEAM <= ALL_TEAMS <= COMPANY
    assert.ok(tcSummary.snapshots.totalLeads <= tlSummary.snapshots.totalLeads);
    assert.ok(tlSummary.snapshots.totalLeads <= tlHeadSummary.snapshots.totalLeads);
    assert.ok(tlHeadSummary.snapshots.totalLeads <= ownerSummary.snapshots.totalLeads);

    // Non-admin roles never receive audit event counts
    assert.equal(tcSummary.operationsReadiness.recentAuditEventsCount, null);
    assert.equal(tlSummary.operationsReadiness.recentAuditEventsCount, null);
    assert.equal(tlHeadSummary.operationsReadiness.recentAuditEventsCount, null);
  });

  await test('API4. Cross-tenant isolation: tenant-apex and tenant-zenith summaries never leak records or tenant metadata', async () => {
    const apexAuth = await loginApi('rahul@telecrm.in');
    const zenithAuth = await loginApi('sameer@zenithedtech.in');
    assert.equal(apexAuth.status, 200);
    assert.equal(zenithAuth.status, 200);

    const apexRes = await fetchSummaryApi('?period=last_30_days', apexAuth.token);
    const zenithRes = await fetchSummaryApi('?period=last_30_days', zenithAuth.token);
    assert.equal(apexRes.status, 200);
    assert.equal(zenithRes.status, 200);

    assert.equal(apexRes.body.workspace.tenantId, 'tenant-apex');
    assert.equal(zenithRes.body.workspace.tenantId, 'tenant-zenith');
    assert.notEqual(apexRes.body.workspace.tenantName, zenithRes.body.workspace.tenantName);

    const apexIds = new Set((apexRes.body.actionCenter.items || []).map((i: any) => i.recordId));
    for (const item of zenithRes.body.actionCenter.items || []) {
      assert.equal(apexIds.has(item.recordId), false, 'Zenith action item must never overlap with Apex record IDs');
    }
  });

  // ===========================================================================
  // PART 3: Live Chromium UI, Interaction, Navigation, WCAG 2.2 AA & Responsive Tests
  // ===========================================================================
  console.log('\n[PART 3] Live Chromium UI, Navigation, Accessibility & Responsive Verification');

  const executablePath = resolveChromiumExecutable();
  let browser: Browser | null = null;

  try {
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);

    await test('UI1. Owner dashboard eliminates duplicate Add Lead/Refresh, removes top-level AccountSecurity banner, and renders single scroll region', async () => {
      await loginPage(page, 'rahul@telecrm.in');
      await page.locator('#sidebar-nav-dashboard').click();
      await page.locator('#dashboard-command-center').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(500);

      const metrics = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button')).filter(
          (b) => getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden'
        );
        const addLeadButtons = buttons.filter((b) => (b.textContent || '').trim().toLowerCase() === 'add lead').length;
        const refreshButtons = buttons.filter((b) => {
          const text = (b.textContent || '').trim().toLowerCase();
          const aria = (b.getAttribute('aria-label') || '').toLowerCase();
          return text === 'refresh' || text === 'refreshing...' || aria.includes('refresh');
        }).length;
        const topAccountSecDetails = Array.from(document.querySelectorAll('details')).filter((d) =>
          (d.textContent || '').includes('Account security')
        ).length;
        const bodyText = document.body.innerText;
        const nestedScrolls = Array.from(document.querySelectorAll('main *')).filter((el) => {
          const st = getComputedStyle(el);
          return (st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20;
        }).filter((el) => !el.closest('table')).length;

        return {
          addLeadButtons,
          refreshButtons,
          topAccountSecDetails,
          hasLegacyWonRepText: bodyText.includes('won rep revenue'),
          nestedScrolls,
        };
      });

      assert.equal(metrics.addLeadButtons, 1, 'Must have exactly 1 visible Add Lead button on dashboard');
      assert.equal(metrics.refreshButtons, 1, 'Must have exactly 1 visible Refresh button on dashboard');
      assert.equal(metrics.topAccountSecDetails, 0, 'Top-level AccountSecurity <details> banner must be removed');
      assert.equal(metrics.hasLegacyWonRepText, false, 'Misleading "won rep revenue" text must never appear');
      assert.ok(metrics.nestedScrolls <= 1, `Dashboard must have at most 1 main scroll region, got ${metrics.nestedScrolls}`);
    });

    await test('UI2. Expanded sidebar default at 1024px & 1280px, persisted compact mode, and Account Security modal + Settings tab', async () => {
      // Check expanded width at 1024px
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.waitForTimeout(150);
      const sidebarWidth1024 = await page.locator('#app-sidebar').evaluate((el) => el.getBoundingClientRect().width);
      assert.ok(sidebarWidth1024 >= 216 && sidebarWidth1024 <= 236, `Desktop sidebar at 1024px must default to expanded (220-228px), got ${sidebarWidth1024}`);

      // Toggle compact mode and verify persistence across reload (wait for 460ms collapse animation)
      await page.locator('#btn-toggle-sidebar-compact').click();
      await page.waitForTimeout(540);
      const compactWidth = await page.locator('#app-sidebar').evaluate((el) => el.getBoundingClientRect().width);
      assert.ok(compactWidth <= 68, `Collapsed sidebar should be 64px, got ${compactWidth}`);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#app-sidebar').waitFor({ state: 'visible', timeout: 15000 });
      const persistedWidth = await page.locator('#app-sidebar').evaluate((el) => el.getBoundingClientRect().width);
      assert.ok(persistedWidth <= 68, `Compact sidebar preference must persist across reload, got ${persistedWidth}`);

      // Restore expanded mode (wait for 420ms expand animation)
      await page.locator('#btn-toggle-sidebar-compact').click();
      await page.waitForTimeout(520);
      await page.setViewportSize({ width: 1280, height: 900 });

      // Open Account Security modal from User Account Menu
      await page.getByRole('button', { name: 'User account and role menu' }).click();
      await page.locator('#btn-open-account-security').click();
      await page.locator('#account-security-modal-title').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.locator('#account-security-modal-title').waitFor({ state: 'hidden' });

      // Verify Settings -> Account Security tab exists for owner
      await page.locator('#sidebar-nav-settings').click();
      await page.locator('#tab-security').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('#tab-security').click();
      await page.getByText(/Two-factor authentication|Authenticator|Account security/i).first().waitFor({ state: 'visible' });
      await page.locator('#sidebar-nav-dashboard').click();
      await page.locator('#dashboard-command-center').waitFor({ state: 'visible' });
    });

    await test('UI3. WCAG 2.1.4 "/" search shortcut can be disabled via User Account Menu and persists cleanly', async () => {
      // Enabled by default
      await page.locator('#dashboard-command-center').click({ position: { x: 10, y: 10 } });
      await page.keyboard.press('/');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'topbar-search-input');

      // Blur search input, then disable shortcut in User Account Menu
      await page.locator('#dashboard-command-center').click({ position: { x: 10, y: 10 } });
      await page.getByRole('button', { name: 'User account and role menu' }).click();
      await page.locator('#btn-toggle-slash-shortcut').click();
      await page.keyboard.press('Escape');
      await page.locator('#dashboard-command-center').click({ position: { x: 10, y: 10 } });
      await page.keyboard.press('/');
      assert.notEqual(
        await page.evaluate(() => document.activeElement?.id),
        'topbar-search-input',
        'Disabled "/" shortcut must not steal focus'
      );

      // Re-enable shortcut so workspace stays at clean default
      await page.getByRole('button', { name: 'User account and role menu' }).click();
      await page.locator('#btn-toggle-slash-shortcut').click();
      await page.keyboard.press('Escape');
    });

    await test('UI4. Period switcher, Pipeline Bars/Table toggle, semantic sr-only table, and Action Center drill-down work end-to-end', async () => {
      // Switch period to Last 30 days and wait for API response
      const [summaryRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/dashboard/summary?period=last_30_days')),
        page.locator('#dashboard-period-select').selectOption('last_30_days'),
      ]);
      assert.equal(summaryRes.status(), 200);
      await page.waitForTimeout(250);

      // Verify Pipeline has Bars/Table toggle and semantic table
      const pipelineSec = page.locator('#dashboard-pipeline-intelligence');
      await pipelineSec.getByRole('button', { name: 'Table', exact: true }).click();
      await pipelineSec.locator('table').first().waitFor({ state: 'visible' });
      await pipelineSec.getByRole('button', { name: 'Bars', exact: true }).click();
      // Even in bars view, sr-only semantic table remains in DOM for screen readers
      assert.ok((await pipelineSec.locator('table').count()) >= 1);

      // Action Center drill-down opens LeadProfileView or navigates to Support/Compliance/Leads
      const actionOpenBtns = page.locator('#dashboard-action-center button', { hasText: /Open|Review/i });
      if ((await actionOpenBtns.count()) > 0) {
        await actionOpenBtns.first().click();
        await page.waitForTimeout(400);
        const pathNow = new URL(page.url()).pathname;
        if (pathNow === '/dashboard') {
          const dashHidden = (await page.locator('#dashboard-command-center').count()) === 0;
          assert.equal(dashHidden, true, 'Action Center Lead click must open LeadProfileView');
          const backBtn = page.getByRole('button', { name: /Back/i }).first();
          await backBtn.click();
          await page.locator('#dashboard-command-center').waitFor({ state: 'visible', timeout: 10000 });
        } else {
          assert.ok(['/leads', '/support', '/compliance'].includes(pathNow), `Unexpected drill-down route: ${pathNow}`);
          await page.locator('#sidebar-nav-dashboard').click();
          await page.locator('#dashboard-command-center').waitFor({ state: 'visible' });
        }
      }

      // KPI Open Pipeline click drills down to /leads with active filter preset
      await page.locator('#kpi-open-pipeline').click();
      await page.waitForTimeout(400);
      assert.equal(new URL(page.url()).pathname, '/leads', 'Clicking Open Pipeline KPI must navigate to /leads');
      await page.locator('#sidebar-nav-dashboard').click();
      await page.locator('#dashboard-command-center').waitFor({ state: 'visible' });
    });

    await test('UI5. Role-specific dashboard compositions render accurately for CTO, TL, and Telecaller', async () => {
      // CTO sees Workspace Configuration Readiness section
      await signOutPage(page);
      await loginPage(page, 'vikas@telecrm.in');
      await page.locator('#sidebar-nav-dashboard').click();
      await page.locator('#dashboard-section-readiness').waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await page.locator('#sidebar-nav-settings').count(), 1);

      // Telecaller sees Personal Queue Focus, hides team performance & restricted admin nav items, never shows false "All callbacks on track"
      await signOutPage(page);
      await loginPage(page, 'amit@telecrm.in');
      await page.locator('#sidebar-nav-dashboard').click();
      await page.locator('#dashboard-personal-focus').waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await page.locator('#dashboard-team-performance').count(), 0);
      assert.equal(await page.locator('#sidebar-nav-reports').count(), 0);
      assert.equal(await page.locator('#sidebar-nav-settings').count(), 0);
      const tcText = await page.locator('#dashboard-command-center').innerText();
      assert.equal(tcText.includes('All callbacks on track'), false, 'Telecaller must not see misleading "All callbacks on track" copy');
    });

    await test('UI6. Dashboard passes rendered axe-core WCAG 2.2 AA scan (0 critical/serious) and 10-viewport responsive reflow in Light & Dark', async () => {
      await signOutPage(page);
      await loginPage(page, 'rahul@telecrm.in');
      await page.locator('#sidebar-nav-dashboard').click();
      await page.locator('#dashboard-command-center').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(350);

      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        const axeResult = await runAxeOnPage(page);
        const seriousOrCritical = (axeResult.violations || []).filter(
          (v: any) => v.impact === 'critical' || v.impact === 'serious'
        );
        assert.equal(
          seriousOrCritical.length,
          0,
          `Axe violations on /dashboard (${theme}): ${JSON.stringify(seriousOrCritical.map((v: any) => ({ id: v.id, impact: v.impact, help: v.help })))}`
        );
      }

      const viewports = [320, 360, 390, 480, 768, 1024, 1280, 1440, 1920, 2560];
      const overflows: string[] = [];
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        for (const width of viewports) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(60);
          const { scrollWidth, innerWidth } = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          if (scrollWidth > innerWidth + 1) {
            overflows.push(`${theme} @ ${width}px: ${scrollWidth} > ${innerWidth}`);
          }
        }
      }
      assert.equal(overflows.length, 0, `Dashboard overflow detected:\n${overflows.join('\n')}`);
      await page.setViewportSize({ width: 1280, height: 900 });
      await setTheme(page, 'light');
      await signOutPage(page);
    });

    await ctx.close();
  } finally {
    if (browser) await browser.close();
  }

  console.log(`\nALL ${passed} DP-UX-015 DASHBOARD REMEDIATION TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('\nDP-UX-015 DASHBOARD REMEDIATION SUITE FAILED:', err?.message || err);
  process.exit(1);
});
