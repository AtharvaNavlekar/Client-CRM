import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, Page } from 'playwright';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const DEV_PASSWORD = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';
const CHROMIUM_EXEC = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs/rbac-verification');

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

interface LoginApiResult {
  token: string;
  user: any;
  permissions: any;
  effectiveAccess: any;
  securityContext: any;
}

async function apiLogin(email: string): Promise<LoginApiResult> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEV_PASSWORD }),
  });
  assert.equal(res.status, 200, `API login failed for ${email}: HTTP ${res.status}`);
  return (await res.json()) as LoginApiResult;
}

async function apiRequest(
  token: string,
  method: string,
  endpoint: string,
  body?: unknown
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function browserLogin(page: Page, email: string): Promise<void> {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email-input').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#login-email-input').fill(email);
  await page.locator('#login-password-input').fill(DEV_PASSWORD);
  await page.locator('#btn-login-submit').click();
  await page.locator('#app-sidebar').waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(700);
}

async function browserSignOut(page: Page): Promise<void> {
  const userMenu = page.locator('#btn-sidebar-user-menu');
  if (await userMenu.isVisible()) {
    await userMenu.click();
    const signOutBtn = page.getByRole('menuitem', { name: /Sign out/i });
    await signOutBtn.waitFor({ state: 'visible', timeout: 6000 });
    await signOutBtn.click();
  } else {
    const mobileMenu = page.locator('button[aria-label="Open navigation menu"]');
    if (await mobileMenu.isVisible()) {
      await mobileMenu.click();
      await page.getByRole('button', { name: /Sign out/i }).first().click();
    }
  }
  await page.locator('#login-email-input').waitFor({ state: 'visible', timeout: 15000 });
}

interface RoleCheckResult {
  name: string;
  passed: boolean;
  detail?: string;
}

const results: RoleCheckResult[] = [];

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, detail: err?.message || String(err) });
    console.error(`  FAIL  ${name}\n        ${err?.message || err}`);
    throw err;
  }
}

async function main() {
  console.log('\n======================================================================');
  console.log('  DP-UX-RBAC-001 — ALL 9 ROLES API, UI & SCREENSHOT VERIFICATION');
  console.log('======================================================================');

  // -------------------------------------------------------------------------
  // PART 1: 7-Layer Backend RBAC Enforcement across all 9 canonical roles
  // -------------------------------------------------------------------------
  console.log('\n[PART 1] Backend 7-Layer RBAC, PII Masking & Delegation Ceiling Verification');

  const tokens: Record<string, LoginApiResult> = {};
  const roleEmails: Record<string, string> = {
    owner: 'rahul@telecrm.in',
    cto: 'vikas@telecrm.in',
    it: 'karan@telecrm.in',
    tl_head: 'ananya@telecrm.in',
    tl: 'priya@telecrm.in',
    telecaller: 'amit@telecrm.in',
    platform_admin: 'admin@platform.internal',
    platform_support: 'support@platform.internal',
    platform_security: 'security@platform.internal',
  };

  await check('API-1. All 9 canonical roles authenticate and receive authoritative effectiveAccess profiles', async () => {
    for (const [role, email] of Object.entries(roleEmails)) {
      const login = await apiLogin(email);
      tokens[role] = login;
      assert.ok(login.effectiveAccess, `${role} must receive effectiveAccess`);
      assert.equal(login.effectiveAccess.role, role, `effectiveAccess.role must match ${role}`);
      assert.equal(
        login.effectiveAccess.approvals.mode,
        'confirmation_and_audit_only',
        `${role} must honestly report confirmation_and_audit_only approval mode`
      );
      assert.equal(login.effectiveAccess.capabilities.approve, false, `${role} capabilities.approve must be false`);
      assert.equal(login.effectiveAccess.capabilities.reject, false, `${role} capabilities.reject must be false`);
    }
  });

  await check('API-2. Layer 5 PII masking & redaction on GET /api/leads for CTO and IT (no raw phone/notes/value)', async () => {
    for (const techRole of ['cto', 'it']) {
      const res = await apiRequest(tokens[techRole].token, 'GET', '/api/leads');
      assert.equal(res.status, 200, `${techRole} GET /api/leads status`);
      const list = Array.isArray(res.data) ? res.data : res.data?.data || [];
      if (list.length > 0) {
        const sample = list[0];
        assert.ok(
          !sample.phone || String(sample.phone).includes('•'),
          `${techRole} must receive masked phone, got: ${sample.phone}`
        );
        assert.equal(sample.value, undefined, `${techRole} must not receive raw deal value`);
        assert.ok(
          sample.fieldRestrictions?.maskedFields?.includes('phone'),
          `${techRole} response must include fieldRestrictions.maskedFields`
        );
      }
    }
  });

  await check('API-3. Telecaller cannot mutate Deal Value (Layer 5 403 FIELD_EDIT_FORBIDDEN)', async () => {
    const listRes = await apiRequest(tokens.telecaller.token, 'GET', '/api/leads');
    const list = Array.isArray(listRes.data) ? listRes.data : listRes.data?.data || [];
    assert.ok(list.length > 0, 'Telecaller must have at least one assigned lead');
    const lead = list[0];
    const tamperRes = await apiRequest(tokens.telecaller.token, 'PUT', `/api/leads/${lead.id}`, {
      value: (lead.value || 100000) + 50000,
      version: lead.version,
    });
    assert.equal(tamperRes.status, 403, `Telecaller deal value edit must return 403, got ${tamperRes.status}`);
  });

  await check('API-4. Delegation ceiling blocks CTO from modifying Owner role or granting unheld DELETE, and blocks IT completely', async () => {
    const settingsRes = await apiRequest(tokens.owner.token, 'GET', '/api/settings');
    assert.equal(settingsRes.status, 200);
    const currentRoles = settingsRes.data.rolePermissions;
    assert.ok(Array.isArray(currentRoles) && currentRoles.length > 0);

    // 1. CTO attempts to alter Owner actions
    const mutatedOwner = currentRoles.map((r: any) =>
      r.role === 'owner' ? { ...r, actions: ['VIEW'] } : r
    );
    const ctoOwnerAttempt = await apiRequest(tokens.cto.token, 'PUT', '/api/settings/roles', {
      rolePermissions: mutatedOwner,
    });
    assert.equal(ctoOwnerAttempt.status, 403, `CTO altering owner must be 403, got ${ctoOwnerAttempt.status}`);

    // 2. CTO attempts to grant DELETE (which CTO does not hold) to IT
    const escalateIt = currentRoles.map((r: any) =>
      r.role === 'it' ? { ...r, actions: [...new Set([...(r.actions || []), 'DELETE'])] } : r
    );
    const ctoEscalateAttempt = await apiRequest(tokens.cto.token, 'PUT', '/api/settings/roles', {
      rolePermissions: escalateIt,
    });
    assert.equal(ctoEscalateAttempt.status, 403, `CTO granting unheld DELETE must be 403, got ${ctoEscalateAttempt.status}`);

    // 3. IT attempts to save roles
    const itAttempt = await apiRequest(tokens.it.token, 'PUT', '/api/settings/roles', {
      rolePermissions: currentRoles,
    });
    assert.equal(itAttempt.status, 403, `IT modifying roles must be 403, got ${itAttempt.status}`);
  });

  await check('API-5. Financial Loan Product mutation restricted (403 for CTO, IT, TL, Telecaller, Platform)', async () => {
    const dummyProduct = {
      productCode: `TEST-RBAC-${Date.now()}`,
      name: 'Unauthorized Product',
      category: 'Personal Loan',
      minAmountRupees: 100000,
      maxAmountRupees: 500000,
      minInterestRatePct: 10.5,
      maxInterestRatePct: 15.5,
      minTenureMonths: 12,
      maxTenureMonths: 60,
    };
    for (const deniedRole of ['cto', 'it', 'tl_head', 'tl', 'telecaller', 'platform_admin']) {
      const res = await apiRequest(tokens[deniedRole].token, 'POST', '/api/loan-products', dummyProduct);
      assert.equal(res.status, 403, `${deniedRole} POST /api/loan-products must return 403, got ${res.status}`);
    }
  });

  await check('API-6. Reports, Audit, Lead Deletion, and Platform Staff isolation boundaries enforced', async () => {
    // IT cannot fetch commercial Reports
    const itReports = await apiRequest(tokens.it.token, 'GET', '/api/reports');
    assert.equal(itReports.status, 403, `IT GET /api/reports must be 403, got ${itReports.status}`);

    // Non-admin tenant roles cannot fetch Audit Logs
    for (const r of ['tl_head', 'tl', 'telecaller']) {
      const auditRes = await apiRequest(tokens[r].token, 'GET', '/api/audit-logs');
      assert.equal(auditRes.status, 403, `${r} GET /api/audit-logs must be 403, got ${auditRes.status}`);
    }

    // Platform Support cannot suspend tenant; Platform Security cannot impersonate
    const supportSuspend = await apiRequest(
      tokens.platform_support.token,
      'POST',
      '/api/platform/tenants/tenant-apex/suspend',
      { reason: 'RBAC negative test' }
    );
    assert.equal(supportSuspend.status, 403, `platform_support suspend must be 403, got ${supportSuspend.status}`);

    const secImpersonate = await apiRequest(
      tokens.platform_security.token,
      'POST',
      '/api/platform/impersonate',
      { tenantId: 'tenant-apex', reason: 'RBAC negative test' }
    );
    assert.equal(secImpersonate.status, 403, `platform_security impersonate must be 403, got ${secImpersonate.status}`);

    // All 3 platform staff roles blocked from raw tenant CRM leads without impersonation
    for (const pRole of ['platform_admin', 'platform_support', 'platform_security']) {
      const leadsRes = await apiRequest(tokens[pRole].token, 'GET', '/api/leads');
      assert.equal(leadsRes.status, 403, `${pRole} GET /api/leads without impersonation must be 403`);
    }
  });

  // -------------------------------------------------------------------------
  // PART 2: Real Chromium UI, Navigation, Mobile & Screenshots for ALL 9 Roles
  // -------------------------------------------------------------------------
  console.log('\n[PART 2] Real Chromium Role-by-Role Workspace, Navigation, Mobile & Screenshot Suite');

  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync(CHROMIUM_EXEC) ? CHROMIUM_EXEC : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const roleSpecs: Array<{
    role: string;
    email: string;
    expectedPath: string;
    expectedHeading: RegExp;
    mustShowNav: string[];
    mustHideNav: string[];
    deniedDirectRoute: string;
    extraUiCheck?: (page: Page) => Promise<void>;
  }> = [
    {
      role: 'owner',
      email: 'rahul@telecrm.in',
      expectedPath: '/dashboard',
      expectedHeading: /Executive Overview/i,
      mustShowNav: ['dashboard', 'leads', 'pipeline', 'loan-products', 'reports', 'compliance', 'activity', 'settings'],
      mustHideNav: ['calls', 'whatsapp', 'platform'],
      deniedDirectRoute: '/platform',
    },
    {
      role: 'cto',
      email: 'vikas@telecrm.in',
      expectedPath: '/dashboard',
      expectedHeading: /System Overview/i,
      mustShowNav: ['dashboard', 'compliance', 'support', 'activity', 'settings'],
      mustHideNav: ['leads', 'pipeline', 'calls', 'whatsapp', 'loan-products', 'platform'],
      deniedDirectRoute: '/leads',
      extraUiCheck: async (page) => {
        const mainText = (await page.locator('main#main-content').textContent()) || '';
        assert.match(mainText, /System & Integration Status/i, 'CTO dashboard must show System & Integration Status');
        assert.match(mainText, /Least-Privilege Boundary/i, 'CTO dashboard must explain commercial PII separation');
        assert.equal(await page.locator('#btn-add-lead-topbar').count(), 0, 'CTO TopBar must not show Add Lead');
      },
    },
    {
      role: 'it',
      email: 'karan@telecrm.in',
      expectedPath: '/dashboard',
      expectedHeading: /IT Operations Overview/i,
      mustShowNav: ['dashboard', 'support', 'activity', 'settings'],
      mustHideNav: ['leads', 'pipeline', 'calls', 'whatsapp', 'reports', 'compliance', 'platform'],
      deniedDirectRoute: '/reports',
      extraUiCheck: async (page) => {
        // IT navigating to Settings should see Users & Access and NOT Pipeline Stages or Custom Fields
        await page.locator('#sidebar-nav-settings').click();
        await page.waitForTimeout(500);
        assert.equal(await page.locator('#tab-pipeline').count(), 0, 'IT Settings must hide Pipeline Stages tab');
        assert.equal(await page.locator('#tab-fields').count(), 0, 'IT Settings must hide Custom Fields tab');
        assert.equal(await page.locator('#btn-save-role-permissions').count(), 0, 'IT Settings must hide Policy Matrix save button');
        await page.locator('#sidebar-nav-dashboard').click();
        await page.waitForTimeout(400);
      },
    },
    {
      role: 'tl_head',
      email: 'ananya@telecrm.in',
      expectedPath: '/dashboard',
      expectedHeading: /Managed Teams Overview/i,
      mustShowNav: ['dashboard', 'leads', 'pipeline', 'leaderboard', 'loan-products', 'reports'],
      mustHideNav: ['settings', 'activity', 'compliance', 'platform'],
      deniedDirectRoute: '/settings',
    },
    {
      role: 'tl',
      email: 'priya@telecrm.in',
      expectedPath: '/dashboard',
      expectedHeading: /Team Overview/i,
      mustShowNav: ['dashboard', 'leads', 'pipeline', 'calls', 'whatsapp', 'loan-products', 'reports'],
      mustHideNav: ['settings', 'activity', 'compliance', 'platform'],
      deniedDirectRoute: '/settings',
    },
    {
      role: 'telecaller',
      email: 'amit@telecrm.in',
      expectedPath: '/dashboard',
      expectedHeading: /My Work/i,
      mustShowNav: ['dashboard', 'leads', 'calls', 'whatsapp'],
      mustHideNav: ['pipeline', 'reports', 'settings', 'activity', 'compliance', 'platform'],
      deniedDirectRoute: '/reports',
      extraUiCheck: async (page) => {
        const mainText = (await page.locator('main#main-content').textContent()) || '';
        assert.match(mainText, /Next-Best-Call Queue/i, 'Telecaller My Work must show Next-Best-Call Queue');
        assert.match(mainText, /Active Loan Products/i, 'Telecaller My Work must show inline Active Loan Products reference');
      },
    },
    {
      role: 'platform_admin',
      email: 'admin@platform.internal',
      expectedPath: '/platform',
      expectedHeading: /Platform Control Plane|Platform Support|Platform Security/i,
      mustShowNav: ['platform', 'activity'],
      mustHideNav: ['dashboard', 'leads', 'pipeline', 'settings'],
      deniedDirectRoute: '/leads',
      extraUiCheck: async (page) => {
        for (const tabLabel of [/Tenants/i, /Security/i, /Impersonation/i, /Billing/i, /Features/i]) {
          assert.ok(
            (await page.getByRole('tab', { name: tabLabel }).count()) > 0,
            `platform_admin must see ${tabLabel} tab`
          );
        }
      },
    },
    {
      role: 'platform_support',
      email: 'support@platform.internal',
      expectedPath: '/platform',
      expectedHeading: /Platform Control Plane|Platform Support|Platform Security/i,
      mustShowNav: ['platform'],
      mustHideNav: ['dashboard', 'leads', 'pipeline', 'activity', 'settings'],
      deniedDirectRoute: '/leads',
      extraUiCheck: async (page) => {
        assert.equal(await page.getByRole('tab', { name: /Billing/i }).count(), 0, 'platform_support must not see Billing tab');
        assert.equal(await page.getByRole('tab', { name: /Features/i }).count(), 0, 'platform_support must not see Features tab');
        assert.equal(await page.getByRole('tab', { name: /Security/i }).count(), 0, 'platform_support must not see Security tab');
        assert.equal(await page.getByRole('button', { name: /Suspend/i }).count(), 0, 'platform_support must not see Suspend button');
      },
    },
    {
      role: 'platform_security',
      email: 'security@platform.internal',
      expectedPath: '/platform',
      expectedHeading: /Platform Control Plane|Platform Support|Platform Security/i,
      mustShowNav: ['platform', 'activity'],
      mustHideNav: ['dashboard', 'leads', 'pipeline', 'settings'],
      deniedDirectRoute: '/leads',
      extraUiCheck: async (page) => {
        assert.equal(await page.getByRole('tab', { name: /Billing/i }).count(), 0, 'platform_security must not see Billing tab');
        assert.equal(await page.getByRole('tab', { name: /Features/i }).count(), 0, 'platform_security must not see Features tab');
        assert.equal(await page.getByRole('button', { name: /^Impersonate$/i }).count(), 0, 'platform_security must not see Impersonate action');
      },
    },
  ];

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  try {
    for (const spec of roleSpecs) {
      await check(`UI-${spec.role}: Desktop & Mobile workspace, sidebar RBAC, zero scrollbars, denied route & screenshots`, async () => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await browserLogin(page, spec.email);

        // 1. Default route & workspace heading
        assert.equal(
          new URL(page.url()).pathname,
          spec.expectedPath,
          `${spec.role} must land on ${spec.expectedPath}, got ${new URL(page.url()).pathname}`
        );
        const mainText = (await page.locator('main#main-content').textContent()) || '';
        assert.match(mainText, spec.expectedHeading, `${spec.role} workspace must match ${spec.expectedHeading}`);

        // 2. Sidebar primary nav strict visibility
        for (const navId of spec.mustShowNav) {
          assert.equal(
            await page.locator(`#sidebar-nav-${navId}`).count(),
            1,
            `${spec.role} sidebar must show #sidebar-nav-${navId}`
          );
        }
        for (const navId of spec.mustHideNav) {
          assert.equal(
            await page.locator(`#sidebar-nav-${navId}`).count(),
            0,
            `${spec.role} sidebar must hide #sidebar-nav-${navId}`
          );
        }

        // 3. Scrollbar-free sidebar check (DPC-UXR-019)
        const sidebarMetrics = await page.evaluate(() => {
          const aside = document.getElementById('app-sidebar');
          const nav = document.getElementById('sidebar-nav-list');
          return {
            asideOverflowY: aside ? getComputedStyle(aside).overflowY : '',
            navHasOverflow: nav ? nav.scrollHeight > nav.clientHeight + 2 : false,
            docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
          };
        });
        assert.equal(sidebarMetrics.navHasOverflow, false, `${spec.role} sidebar nav must not overflow vertically`);
        assert.equal(sidebarMetrics.docOverflowX, false, `${spec.role} desktop must not overflow horizontally`);

        // 4. Role-specific functional assertions
        if (spec.extraUiCheck) {
          await spec.extraUiCheck(page);
        }

        // 5. Desktop screenshot
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `${spec.role}-desktop.png`),
          fullPage: false,
        });

        // 6. Direct unauthorized URL attempt
        await page.goto(`${BASE_URL}${spec.deniedDirectRoute}`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: /Access restricted/i }).waitFor({ state: 'visible', timeout: 8000 });
        await page.getByRole('button', { name: /Go to My Workspace/i }).click();
        await page.waitForTimeout(500);
        assert.equal(new URL(page.url()).pathname, spec.expectedPath);

        // 7. Mobile viewport (390x844) BottomNavBar RBAC & screenshot
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(450);
        const mobileOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        assert.equal(mobileOverflow, false, `${spec.role} mobile (390x844) must not overflow horizontally`);

        if (['cto', 'it', 'platform_admin', 'platform_support', 'platform_security'].includes(spec.role)) {
          assert.equal(
            await page.locator('#mobile-nav-add-lead').count(),
            0,
            `${spec.role} mobile bottom nav must NOT show Add Lead button`
          );
        }

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `${spec.role}-mobile.png`),
          fullPage: false,
        });

        // 8. Return to desktop & clean logout
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.waitForTimeout(300);
        await browserSignOut(page);
      });
    }
  } finally {
    await browser.close();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log('\n======================================================================');
  console.log(`  ALL-9-ROLES VERIFICATION SUMMARY: ${passedCount}/${results.length} PASSED`);
  console.log(`  Screenshots written to: ${SCREENSHOT_DIR}`);
  console.log('======================================================================\n');
}

main().catch((err) => {
  console.error('\nRBAC WORKSPACE VERIFICATION FAILED:', err);
  process.exit(1);
});
