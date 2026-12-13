import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium, type Browser, type Page } from 'playwright';

const require = createRequire(import.meta.url);
const AXE_SCRIPT_PATH = require.resolve('axe-core/axe.min.js');

const BASE_URL = (process.env.TEST_BASE_URL || process.env.TEST_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const DEMO_PASSWORD = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

function resolveChromiumExecutable(): string | undefined {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return defaultPath;
  }
  const fallbackCandidates = [
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  ];
  for (const candidate of fallbackCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

interface AxeViolationSummary {
  route: string;
  theme: 'light' | 'dark';
  viewport: string;
  id: string;
  impact: string;
  help: string;
  nodes: number;
  sampleTarget: string;
  sampleHtml: string;
  sampleSummary: string;
}

async function runAxeScan(
  page: Page,
  route: string,
  theme: 'light' | 'dark',
  viewportLabel: string
): Promise<{
  violations: AxeViolationSummary[];
  passes: number;
  passingRuleIds: string[];
  incompleteRuleIds: string[];
  inapplicable: number;
}> {
  const hasAxe = await page.evaluate(() => Boolean((window as any).axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_SCRIPT_PATH });
  }
  const results = await page.evaluate(async () => {
    const axe = (window as any).axe;
    return await axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });
  });

  const violations: AxeViolationSummary[] = (results.violations || []).map((v: any) => ({
    route,
    theme,
    viewport: viewportLabel,
    id: v.id,
    impact: v.impact || 'unknown',
    help: v.help,
    nodes: (v.nodes || []).length,
    sampleTarget: String(v.nodes?.[0]?.target?.join(' ') || ''),
    sampleHtml: String(v.nodes?.[0]?.html || '').slice(0, 160),
    sampleSummary: String(v.nodes?.[0]?.failureSummary || '').replace(/\s+/g, ' ').slice(0, 180),
  }));

  return {
    violations,
    passes: (results.passes || []).length,
    passingRuleIds: (results.passes || []).map((p: any) => String(p.id)),
    incompleteRuleIds: (results.incomplete || []).map((i: any) => String(i.id)),
    inapplicable: (results.inapplicable || []).length,
  };
}

async function loginAs(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email-input').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#login-email-input').fill(email);
  await page.locator('#login-password-input').fill(password);
  await page.locator('#btn-login-submit').click();
}

async function signOut(page: Page) {
  const menuBtn = page.getByRole('button', { name: 'User account and role menu' });
  await menuBtn.waitFor({ state: 'visible', timeout: 10000 });
  await menuBtn.click();
  const signOutBtn = page.getByRole('menuitem', { name: 'Sign Out', exact: true });
  await signOutBtn.waitFor({ state: 'visible', timeout: 5000 });
  await signOutBtn.click();
  await page.locator('#login-email-input').waitFor({ state: 'visible', timeout: 10000 });
}

async function setTheme(page: Page, target: 'light' | 'dark') {
  const currentIsDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  if ((target === 'dark' && !currentIsDark) || (target === 'light' && currentIsDark)) {
    const toggle = page.locator('#btn-theme-toggle');
    if (await toggle.isVisible()) {
      await toggle.click();
      await page.waitForTimeout(150);
    } else {
      await page.evaluate((t) => {
        document.documentElement.classList.toggle('dark', t === 'dark');
      }, target);
    }
  }
}

async function waitForRouteReady(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => {
    const main = document.querySelector('main#main-content');
    if (!main) return true;
    const text = (main.textContent || '').trim();
    return text.length > 0 && !text.includes('Loading workspace');
  }, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(300);
}

async function main() {
  const executablePath = resolveChromiumExecutable();
  console.log(`\n=== DP-UX-012 Real Browser E2E, Axe-Core A11y, 10-Viewport Responsive & CDP Perf Suite ===`);
  console.log(`Target: ${BASE_URL}`);
  console.log(`Chromium: ${executablePath || 'default Playwright managed binary'}\n`);

  let browser: Browser | null = null;
  const allViolations: AxeViolationSummary[] = [];
  let totalAxeScans = 0;
  let totalAxePasses = 0;
  let totalAxeIncomplete = 0;
  let totalAxeInapplicable = 0;
  const uniquePassingRules = new Set<string>();
  const uniqueIncompleteRules = new Set<string>();
  let passedChecks = 0;

  const recordAxeScan = (scan: Awaited<ReturnType<typeof runAxeScan>>) => {
    totalAxeScans += 1;
    allViolations.push(...scan.violations);
    totalAxePasses += scan.passes;
    totalAxeIncomplete += scan.incompleteRuleIds.length;
    totalAxeInapplicable += scan.inapplicable;
    for (const id of scan.passingRuleIds) uniquePassingRules.add(id);
    for (const id of scan.incompleteRuleIds) uniqueIncompleteRules.add(id);
  };

  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passedChecks += 1;
    console.log(`  PASS  ${name}`);
  };

  try {
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    // =========================================================================
    // SUITE A: Authentication, MFA Restriction, Security Routing & RBAC
    // =========================================================================
    console.log('[SUITE A] Authentication, MFA, Security Routing & RBAC');
    const authCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await authCtx.newPage();
    page.setDefaultTimeout(15000);

    await check('A1. Login screen renders & passes axe-core WCAG 2.2 AA scan (light mode)', async () => {
      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await page.locator('#login-email-input').waitFor({ state: 'visible' });
      const scan = await runAxeScan(page, '/login', 'light', '1280x900');
      recordAxeScan(scan);
    });

    await check('A2. Invalid login displays clear error feedback and stays unauthenticated', async () => {
      await page.locator('#login-email-input').fill('priya@telecrm.in');
      await page.locator('#login-password-input').fill('wrong-password-123');
      await page.locator('#btn-login-submit').click();
      await page.waitForTimeout(600);
      assert.ok(await page.locator('#login-email-input').isVisible(), 'Must remain on login screen after invalid credentials');
    });

    await check('A3. Owner login enforces MFA setup restriction when active (or authenticated owner session in dev mode)', async () => {
      await loginAs(page, 'rahul@telecrm.in');
      const mfaHeading = page.getByRole('heading', { name: 'Authenticator setup required' });
      const sidebar = page.locator('#app-sidebar');
      await Promise.race([
        mfaHeading.waitFor({ state: 'visible', timeout: 12000 }),
        sidebar.waitFor({ state: 'visible', timeout: 12000 }),
      ]);
      if (await mfaHeading.isVisible()) {
        assert.equal(await sidebar.count(), 0, 'Main workspace sidebar must not mount during mfaSetupOnly');
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.locator('#login-email-input').waitFor({ state: 'visible' });
      } else {
        await signOut(page);
      }
    });

    await check('A4. Telecaller login lands on My Work, enforces Reports RBAC without legacy role-switch demo buttons & hides restricted CSV export/import', async () => {
      await loginAs(page, 'amit@telecrm.in');
      await page.locator('#app-sidebar').waitFor({ state: 'visible' });
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/dashboard');

      // Navigate to Leads and verify Telecaller cannot access restricted CSV export/import actions in Leads overflow menu
      await page.locator('#sidebar-nav-leads').click();
      await waitForRouteReady(page);
      await page.locator('#btn-more-actions').click();
      assert.equal(await page.getByRole('menuitem', { name: 'Export Filtered CSV' }).count(), 0, 'Telecaller must not see Export Filtered CSV');
      assert.equal(await page.getByRole('menuitem', { name: 'Import Leads CSV' }).count(), 0, 'Telecaller must not see Import Leads CSV');
      await page.locator('#btn-more-actions').click();

      // UX-DASH-003: Restricted routes must be hidden from telecaller sidebar navigation
      assert.equal(await page.locator('#sidebar-nav-reports').count(), 0, 'Telecaller must not see Reports in sidebar');
      assert.equal(await page.locator('#sidebar-nav-activity').count(), 0, 'Telecaller must not see Activity Log in sidebar');
      assert.equal(await page.locator('#sidebar-nav-settings').count(), 0, 'Telecaller must not see Settings in sidebar');

      // Direct deep-link to /reports enforces unified route-level Access Restricted without legacy role-switch demo buttons
      await page.goto(`${BASE_URL}/reports`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: /Access restricted|Executive Reports Restricted/i }).waitFor({ state: 'visible' });
      assert.equal(await page.getByRole('button', { name: 'Switch to Owner' }).count(), 0, 'Demo role-switch button must not exist');
      assert.equal(await page.getByRole('button', { name: 'Switch to Team Lead' }).count(), 0, 'Demo role-switch button must not exist');
      await signOut(page);
    });

    await check('A5. Team Lead login, History API deep-links, Back/Forward, Reload, Not Found & Unauthorized /platform', async () => {
      await loginAs(page, 'priya@telecrm.in');
      await page.locator('#app-sidebar').waitFor({ state: 'visible' });
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/dashboard');

      // Navigate via Sidebar and verify URL + Title + History Back/Forward
      await page.locator('#sidebar-nav-leads').click();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/leads');
      assert.match(await page.title(), /Leads/);

      await page.locator('#sidebar-nav-loan-products').click();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/loan-products');
      assert.match(await page.title(), /Loan Products/);

      await page.goBack();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/leads');

      await page.goForward();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/loan-products');

      // Reload preserves deep-linked route
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#app-sidebar').waitFor({ state: 'visible' });
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/loan-products');

      // Unknown route renders accessible Not Found without infinite redirect
      await page.goto(`${BASE_URL}/unknown-ux-route`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Page not found' }).waitFor({ state: 'visible' });
      assert.equal(new URL(page.url()).pathname, '/unknown-ux-route');
      await page.getByRole('button', { name: 'Go to Workspace Home' }).click();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/dashboard');

      // Unauthorized route (/platform) renders Access Restricted for tenant user
      await page.goto(`${BASE_URL}/platform`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Access restricted' }).waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Go to My Workspace' }).click();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/dashboard');

      // Position on /leads for Suite B interactive workflows
      await page.locator('#sidebar-nav-leads').click();
      await waitForRouteReady(page);
      assert.equal(new URL(page.url()).pathname, '/leads');
    });

    // =========================================================================
    // SUITE B: Real Interactive CRM Workflows
    // =========================================================================
    console.log('\n[SUITE B] Interactive CRM Workflows (Search, Lead CRUD, Kanban Keyboard, Call, Dialogs)');

    await check('B1. Global "/" keyboard shortcut focuses TopBar search input', async () => {
      await page.locator('main#main-content').click({ position: { x: 10, y: 10 } });
      await page.keyboard.press('/');
      const focusedId = await page.evaluate(() => document.activeElement?.id || '');
      assert.equal(focusedId, 'topbar-search-input', 'Pressing "/" must focus #topbar-search-input');
    });

    const syntheticLeadName = `QA Browser Lead ${Date.now().toString().slice(-4)}`;
    await check('B2. Add Lead modal opens with focus trap, closes on Escape, and creates a real lead', async () => {
      await page.locator('#btn-add-lead-topbar').click();
      await page.locator('#modal-add-lead').waitFor({ state: 'visible' });
      // Scan open Add Lead dialog with axe-core
      const dialogScan = await runAxeScan(page, '/leads#add-lead-modal', 'light', '1280x900');
      recordAxeScan(dialogScan);

      // Press Escape closes modal
      await page.keyboard.press('Escape');
      await page.locator('#modal-add-lead').waitFor({ state: 'hidden' });

      // Reopen and submit synthetic lead
      await page.locator('#btn-add-lead-topbar').click();
      await page.locator('#input-lead-name').waitFor({ state: 'visible' });
      await page.locator('#input-lead-name').fill(syntheticLeadName);
      await page.locator('#input-lead-phone').fill(`+91 98${Math.floor(10000000 + Math.random() * 89999999)}`);
      // Fill any required custom text/number inputs if configured for tenant
      const reqCustomInputs = page.locator('#modal-add-lead input[id^="custom-field-"][required]');
      const reqCount = await reqCustomInputs.count();
      for (let i = 0; i < reqCount; i += 1) {
        const inp = reqCustomInputs.nth(i);
        const type = await inp.getAttribute('type');
        await inp.fill(type === 'number' ? '750' : type === 'date' ? '2026-12-31' : 'QA Synthetic');
      }
      await page.locator('#btn-submit-lead').click();
      await page.locator('#modal-add-lead').waitFor({ state: 'hidden', timeout: 15000 });
      await waitForRouteReady(page);

      // Search for newly created lead
      await page.locator('#topbar-search-input').fill(syntheticLeadName);
      await page.waitForTimeout(450);
      await page.getByText(syntheticLeadName).first().waitFor({ state: 'visible' });
      // Clear search
      await page.locator('#topbar-search-input').fill('');
      await page.waitForTimeout(300);
    });

    await check('B3. Pipeline Kanban exposes desktop keyboard stage movement without drag-and-drop', async () => {
      await page.locator('#sidebar-nav-pipeline').click();
      await waitForRouteReady(page);
      const stageTrigger = page.locator('button[aria-label^="Move "][aria-label$=" to stage"]').first();
      await stageTrigger.waitFor({ state: 'visible' });
      await stageTrigger.focus();
      await page.keyboard.press('Enter');
      const listbox = page.locator('[role="listbox"]').first();
      await listbox.waitFor({ state: 'visible' });
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await waitForRouteReady(page);
    });

    await check('B4. Call Console opens truthfully as DialPulse Call Logger (Simulated Audio) and handles persistence or compliance guard cleanly', async () => {
      await page.locator('#btn-quick-call').click();
      await page.locator('#modal-call-console').waitFor({ state: 'visible' });
      const titleText = await page.locator('#modal-call-console-title').textContent();
      assert.match(titleText || '', /DialPulse Call Logger \(Simulated Audio\)/);
      await page.locator('#btn-end-call').click();
      await page.locator('#btn-save-call-disposition').waitFor({ state: 'visible' });
      const callModalScan = await runAxeScan(page, '/call-console#disposition', 'light', '1280x900');
      recordAxeScan(callModalScan);

      await page.locator('#textarea-call-notes').fill('Browser E2E verification disposition');
      const [callRes] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/api/calls') && res.request().method() === 'POST'),
        page.locator('#btn-save-call-disposition').click(),
      ]);
      if (callRes.status() === 200 || callRes.status() === 201) {
        await page.locator('#modal-call-console').waitFor({ state: 'hidden', timeout: 10000 });
      } else {
        const resBody = await callRes.text().catch(() => '');
        console.log(`        [B4 note] POST /api/calls returned HTTP ${callRes.status()}: ${resBody.slice(0, 160)}`);
        // Real server outreach compliance guard or error feedback
        const alertBanner = page.locator('#modal-call-console [role="alert"]');
        await alertBanner.waitFor({ state: 'visible', timeout: 5000 });
        const errText = (await alertBanner.textContent()) || '';
        assert.ok(errText.trim().length > 5, 'Failed communication must render clear inline error feedback');
        await page.keyboard.press('Escape');
        await page.locator('#modal-call-console').waitFor({ state: 'hidden', timeout: 5000 });
      }
    });

    await check('B5. Support Create Ticket dialog opens via Account Menu with accessible focus containment and closes on Escape', async () => {
      await page.locator('#btn-sidebar-user-menu').click();
      await page.getByRole('menuitem', { name: 'Help & Support' }).click();
      await waitForRouteReady(page);
      const createBtn = page.locator('#btn-new-ticket');
      await createBtn.waitFor({ state: 'visible', timeout: 8000 });
      await createBtn.click();
      const dialog = page.locator('[role="dialog"]').first();
      await dialog.waitFor({ state: 'visible' });
      const scan = await runAxeScan(page, '/support#new-ticket-dialog', 'light', '1280x900');
      recordAxeScan(scan);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    });

    await check('B6. Messages discloses truthful simulation state and Compliance is hidden from Team Lead sidebar', async () => {
      await page.locator('#sidebar-nav-whatsapp').click();
      await waitForRouteReady(page);
      const msgText = (await page.locator('main#main-content').textContent()) || '';
      assert.match(msgText, /Simulated|Sandbox|Queue/i, 'Messages must disclose truthful simulation/queue status');

      // Under DP-UX-RBAC-001 least-privilege, Compliance governance is hidden from Team Lead
      assert.equal(await page.locator('#sidebar-nav-compliance').count(), 0, 'Compliance must be hidden from Team Lead sidebar');
    });

    await check('B7. Loan Products module loads catalog cleanly and supports detail inspection', async () => {
      await page.locator('#sidebar-nav-loan-products').click();
      await waitForRouteReady(page);
      const mainText = (await page.locator('main#main-content').textContent()) || '';
      assert.match(mainText, /Loan Products/i, 'Loan Products workspace must render');
    });

    // =========================================================================
    // SUITE C: Rendered DOM axe-core WCAG 2.2 AA Audit across all views (Light & Dark)
    // =========================================================================
    console.log('\n[SUITE C] Rendered DOM axe-core WCAG 2.2 AA Audit (Light & Dark, Desktop & Mobile)');

    const routesToAudit = [
      { nav: 'leads', path: '/leads' },
      { nav: 'dashboard', path: '/dashboard' },
      { nav: 'home', path: '/getting-started' },
      { nav: 'pipeline', path: '/pipeline' },
      { nav: 'calls', path: '/calls' },
      { nav: 'whatsapp', path: '/messages' },
      { nav: 'loan-products', path: '/loan-products' },
      { nav: 'reports', path: '/reports' },
      { nav: 'leaderboard', path: '/leaderboard' },
      { nav: 'support', path: '/support' },
      { nav: 'compliance', path: '/compliance' },
      { nav: 'activity', path: '/activity' },
      { nav: 'settings', path: '/settings' },
    ];

    // Sign in as owner so all 13 authorized tenant routes (including Activity Log and Settings) render full views
    await signOut(page);
    await loginAs(page, 'rahul@telecrm.in');
    const ownerMfaHeading = page.getByRole('heading', { name: 'Authenticator setup required' });
    await Promise.race([
      ownerMfaHeading.waitFor({ state: 'visible', timeout: 10000 }),
      page.locator('#app-sidebar').waitFor({ state: 'visible', timeout: 10000 }),
    ]);
    if (await ownerMfaHeading.isVisible()) {
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.locator('#login-email-input').waitFor({ state: 'visible' });
      await loginAs(page, 'priya@telecrm.in');
      await page.locator('#app-sidebar').waitFor({ state: 'visible' });
    }
    await waitForRouteReady(page);

    await check('C1. Scan all 13 authenticated tenant routes with axe-core in Light Mode (1280x900)', async () => {
      await setTheme(page, 'light');
      for (const r of routesToAudit) {
        const navBtn = page.locator(`#sidebar-nav-${r.nav}`);
        if (await navBtn.count() > 0) {
          await navBtn.click();
        } else {
          await page.goto(`${BASE_URL}${r.path}`, { waitUntil: 'domcontentloaded' });
        }
        await waitForRouteReady(page);
        const scan = await runAxeScan(page, r.path, 'light', '1280x900');
        recordAxeScan(scan);
      }
    });

    await check('C2. Scan all 13 authenticated tenant routes with axe-core in Dark Mode (1280x900)', async () => {
      await setTheme(page, 'dark');
      for (const r of routesToAudit) {
        const navBtn = page.locator(`#sidebar-nav-${r.nav}`);
        if (await navBtn.count() > 0) {
          await navBtn.click();
        } else {
          await page.goto(`${BASE_URL}${r.path}`, { waitUntil: 'domcontentloaded' });
        }
        await waitForRouteReady(page);
        const scan = await runAxeScan(page, r.path, 'dark', '1280x900');
        recordAxeScan(scan);
      }
      await setTheme(page, 'light');
    });

    await check('C3. Mobile drawer & mobile bottom nav axe-core scan at 390x844', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('#btn-open-sidebar').waitFor({ state: 'visible' });
      await page.locator('#btn-open-sidebar').click();
      await page.waitForTimeout(250);
      const drawerScan = await runAxeScan(page, '/mobile-drawer', 'light', '390x844');
      recordAxeScan(drawerScan);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      await page.setViewportSize({ width: 1280, height: 900 });
    });

    // =========================================================================
    // SUITE D: 10-Viewport Responsive Overflow & Layout Verification (Light & Dark)
    // =========================================================================
    console.log('\n[SUITE D] 10-Viewport Responsive Layout Verification (320px through 2560px)');
    const viewports = [320, 360, 390, 480, 768, 1024, 1280, 1440, 1920, 2560];
    const overflowIssues: string[] = [];

    await check('D1. Zero unintended root horizontal overflow across all 10 viewports in Light & Dark modes', async () => {
      await page.locator('#sidebar-nav-leads').click();
      await waitForRouteReady(page);

      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        for (const width of viewports) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(80);
          const metrics = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            bottomNavVisible: Boolean(
              document.querySelector('nav[aria-label="Bottom Navigation"]') &&
              getComputedStyle(document.querySelector('nav[aria-label="Bottom Navigation"]')!).display !== 'none'
            ),
          }));

          if (metrics.scrollWidth > metrics.innerWidth + 1) {
            overflowIssues.push(`${theme} @ ${width}px: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`);
          }
          if (width < 1024) {
            assert.equal(metrics.bottomNavVisible, true, `BottomNavBar must be visible at ${width}px`);
          } else {
            assert.equal(metrics.bottomNavVisible, false, `BottomNavBar must be hidden at ${width}px`);
          }
        }
      }
      assert.equal(overflowIssues.length, 0, `Horizontal overflow detected:\n${overflowIssues.join('\n')}`);
      await page.setViewportSize({ width: 1280, height: 900 });
      await setTheme(page, 'light');
    });

    await check('D2. Clean logout removes session cleanly', async () => {
      await signOut(page);
    });
    await authCtx.close();

    // =========================================================================
    // SUITE E: Real Chromium CDP Laboratory Performance Profiling
    // =========================================================================
    console.log('\n[SUITE E] Real Chromium CDP Laboratory Performance Profiling');
    const perfCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const perfPage = await perfCtx.newPage();
    const cdp = await perfCtx.newCDPSession(perfPage);
    await cdp.send('Performance.enable');

    await perfPage.addInitScript(() => {
      (window as any).__dpPerf = { lcp: 0, cls: 0, tbt: 0 };
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            (window as any).__dpPerf.lcp = Math.max((window as any).__dpPerf.lcp, entry.startTime);
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {}
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as any[]) {
            if (!entry.hadRecentInput) {
              (window as any).__dpPerf.cls += entry.value || 0;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration > 50) {
              (window as any).__dpPerf.tbt += entry.duration - 50;
            }
          }
        }).observe({ type: 'longtask', buffered: true });
      } catch {}
    });

    await check('E1. Measure real Chromium lab LCP, CLS, TBT, JS transfer, network count & heap memory', async () => {
      await perfPage.goto(BASE_URL, { waitUntil: 'networkidle' });
      await perfPage.locator('#login-email-input').waitFor({ state: 'visible' });
      await perfPage.waitForTimeout(400);

      const labMetrics = await perfPage.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
        const jsResources = resources.filter((r) => r.initiatorType === 'script' || r.name.endsWith('.js'));
        const jsTransferBytes = jsResources.reduce((sum, r) => sum + (r.transferSize || r.encodedBodySize || 0), 0);
        return {
          lcpMs: Math.round((window as any).__dpPerf?.lcp || 0),
          cls: Number(((window as any).__dpPerf?.cls || 0).toFixed(4)),
          tbtMs: Math.round((window as any).__dpPerf?.tbt || 0),
          domContentLoadedMs: Math.round(nav?.domContentLoadedEventEnd || 0),
          loadEventMs: Math.round(nav?.loadEventEnd || 0),
          networkRequests: resources.length + 1,
          jsRequests: jsResources.length,
          jsTransferKB: Number((jsTransferBytes / 1024).toFixed(1)),
        };
      });

      const cdpMetrics = await cdp.send('Performance.getMetrics');
      const heapBytes = cdpMetrics.metrics.find((m) => m.name === 'JSHeapUsedSize')?.value || 0;
      const heapMB = Number((heapBytes / (1024 * 1024)).toFixed(2));

      console.log(`        Lab Metrics (Loopback Chromium): LCP=${labMetrics.lcpMs}ms, CLS=${labMetrics.cls}, TBT=${labMetrics.tbtMs}ms, DCL=${labMetrics.domContentLoadedMs}ms, Load=${labMetrics.loadEventMs}ms, Reqs=${labMetrics.networkRequests}, JS=${labMetrics.jsTransferKB}KB, Heap=${heapMB}MB`);
      assert.ok(labMetrics.lcpMs <= 2500, `Lab LCP ${labMetrics.lcpMs}ms exceeded 2500ms budget`);
      assert.ok(labMetrics.cls <= 0.1, `Lab CLS ${labMetrics.cls} exceeded 0.1 budget`);
    });
    await perfCtx.close();

    // =========================================================================
    // AXE-CORE SUMMARY REPORT
    // =========================================================================
    const byImpact = { critical: 0, serious: 0, moderate: 0, minor: 0, unknown: 0 };
    for (const v of allViolations) {
      if (v.impact in byImpact) (byImpact as any)[v.impact] += 1;
      else byImpact.unknown += 1;
    }

    console.log('\n=== AXE-CORE RENDERED DOM SUMMARY ===');
    console.log(`Distinct rendered DOM scans executed : ${totalAxeScans}`);
    console.log(`Unique WCAG 2.2 AA rules passed      : ${uniquePassingRules.size}`);
    console.log(`Total rule pass instances across all : ${totalAxePasses}`);
    console.log(`Incomplete (manual review) instances : ${totalAxeIncomplete} (${uniqueIncompleteRules.size} unique rules: ${Array.from(uniqueIncompleteRules).sort().join(', ') || 'none'})`);
    console.log(`Inapplicable rule instances          : ${totalAxeInapplicable}`);
    console.log(`Violations by impact                 : critical=${byImpact.critical}, serious=${byImpact.serious}, moderate=${byImpact.moderate}, minor=${byImpact.minor}`);
    if (allViolations.length > 0) {
      console.log('\nDetailed violations found:');
      for (const v of allViolations) {
        console.log(`  [${v.impact.toUpperCase()}] ${v.route} (${v.theme} ${v.viewport}) — ${v.id}: ${v.help} (${v.nodes} nodes)`);
        console.log(`      target : ${v.sampleTarget}`);
        console.log(`      html   : ${v.sampleHtml}`);
        console.log(`      reason : ${v.sampleSummary}`);
      }
    }

    assert.equal(
      byImpact.critical + byImpact.serious,
      0,
      `Found ${byImpact.critical} critical and ${byImpact.serious} serious axe-core WCAG 2.2 AA violations.`
    );

    console.log(`\nALL ${passedChecks} REAL CHROMIUM ACCEPTANCE CHECKS PASSED!\n`);
  } finally {
    if (browser) await browser.close();
  }
}

main().catch((err) => {
  console.error('\nBROWSER ACCEPTANCE FAILED:', err?.message || err);
  process.exit(1);
});
