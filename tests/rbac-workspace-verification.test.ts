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

    const secSuspend = await apiRequest(
      tokens.platform_security.token,
      'POST',
      '/api/platform/tenants/tenant-apex/suspend',
      { reason: 'RBAC negative test' }
    );
    assert.equal(secSuspend.status, 403, `platform_security suspend must be 403, got ${secSuspend.status}`);

    const secReactivate = await apiRequest(
      tokens.platform_security.token,
      'POST',
      '/api/platform/tenants/tenant-apex/reactivate'
    );
    assert.equal(secReactivate.status, 403, `platform_security reactivate must be 403, got ${secReactivate.status}`);

    // All 3 platform staff roles blocked from raw tenant CRM leads without impersonation
    for (const pRole of ['platform_admin', 'platform_support', 'platform_security']) {
      const leadsRes = await apiRequest(tokens[pRole].token, 'GET', '/api/leads');
      assert.equal(leadsRes.status, 403, `${pRole} GET /api/leads without impersonation must be 403`);
    }
  });

  await check('API-7. Sensitive-field masking enforced server-side across calls, messages, activity, dashboard summary, and exports', async () => {
    const ownerLeadsRes = await apiRequest(tokens.owner.token, 'GET', '/api/leads');
    assert.equal(ownerLeadsRes.status, 200);
    const ownerLeads = ownerLeadsRes.data as any[];
    assert.ok(ownerLeads.length > 0, 'Need seeded tenant leads');
    const sampleLead = ownerLeads[0];
    const rawDigits = String(sampleLead.phone || '').replace(/\D/g, '').slice(-10);
    assert.ok(rawDigits.length >= 8, 'Owner must receive full unmasked phone digits');

    for (const techRole of ['cto', 'it']) {
      // 1. /api/calls must mask leadPhone and redact commercial notes
      const callsRes = await apiRequest(tokens[techRole].token, 'GET', '/api/calls');
      assert.equal(callsRes.status, 200, `${techRole} GET /api/calls expected 200`);
      for (const c of (callsRes.data as any[]) || []) {
        if (c.leadPhone) {
          assert.ok(
            String(c.leadPhone).includes('••••') || String(c.leadPhone) === '[Restricted]',
            `${techRole} /api/calls leaked unmasked phone: ${c.leadPhone}`
          );
        }
        assert.match(String(c.notes || ''), /Restricted|Masked/, `${techRole} /api/calls leaked raw call notes`);
      }

      // 2. /api/leads/:id/activity must mask nested call phones & notes
      const actRes = await apiRequest(tokens[techRole].token, 'GET', `/api/leads/${sampleLead.id}/activity`);
      assert.equal(actRes.status, 200, `${techRole} GET /api/leads/:id/activity expected 200`);
      for (const c of (actRes.data?.calls as any[]) || []) {
        if (c.leadPhone) {
          assert.ok(
            String(c.leadPhone).includes('••••') || String(c.leadPhone) === '[Restricted]',
            `${techRole} /api/leads/:id/activity leaked unmasked phone: ${c.leadPhone}`
          );
        }
        assert.match(String(c.notes || ''), /Restricted|Masked/, `${techRole} /api/leads/:id/activity leaked raw notes`);
      }

      // 3. /api/messages must redact customer conversation bodies
      const msgRes = await apiRequest(tokens[techRole].token, 'GET', '/api/messages');
      assert.equal(msgRes.status, 200, `${techRole} GET /api/messages expected 200`);
      for (const m of (msgRes.data as any[]) || []) {
        assert.match(String(m.text || ''), /Restricted|Masked/, `${techRole} /api/messages leaked customer message text`);
      }

      // 4. /api/dashboard/summary must never leak unmasked customer phone numbers or deal values
      const dashRes = await apiRequest(tokens[techRole].token, 'GET', '/api/dashboard/summary?period=this_month');
      assert.equal(dashRes.status, 200, `${techRole} GET /api/dashboard/summary expected 200`);
      const dashJson = JSON.stringify(dashRes.data || {});
      assert.equal(dashJson.includes(rawDigits), false, `${techRole} /api/dashboard/summary leaked unmasked phone digits`);
      for (const bucket of ['overdue', 'dueToday', 'upcoming']) {
        for (const item of dashRes.data?.followUps?.[bucket] || []) {
          if (item.leadPhone) {
            assert.ok(
              String(item.leadPhone).includes('••••') || String(item.leadPhone) === '[Restricted]',
              `${techRole} dashboard followUps.${bucket} leaked unmasked phone: ${item.leadPhone}`
            );
          }
          assert.equal(Number(item.valueInr || 0), 0, `${techRole} dashboard followUps.${bucket} leaked commercial valueInr`);
        }
      }

      // 5. /api/leads/export must be strictly denied (403)
      const exportRes = await apiRequest(tokens[techRole].token, 'GET', '/api/leads/export?format=csv');
      assert.equal(exportRes.status, 403, `${techRole} GET /api/leads/export must return 403`);
    }

    // Telecaller & TL also cannot export
    for (const nonExportRole of ['telecaller', 'tl']) {
      const exportRes = await apiRequest(tokens[nonExportRole].token, 'GET', '/api/leads/export?format=csv');
      assert.equal(exportRes.status, 403, `${nonExportRole} GET /api/leads/export must return 403`);
    }
  });

  await check('API-8. Live HTTP permission revocation immediately invalidates EffectiveAccessProfile and blocks mutations without re-login', async () => {
    const settingsRes = await apiRequest(tokens.owner.token, 'GET', '/api/settings');
    assert.equal(settingsRes.status, 200);
    const originalRoles = (settingsRes.data?.rolePermissions || []) as any[];
    assert.ok(originalRoles.length >= 6, 'Tenant settings must include all 6 configurable roles');

    const tlLeadsRes = await apiRequest(tokens.tl.token, 'GET', '/api/leads');
    assert.equal(tlLeadsRes.status, 200);
    const targetLead = (tlLeadsRes.data as any[])[0];
    assert.ok(targetLead?.id, 'TL must have at least one team lead');

    try {
      // Revoke EDIT from tl while priya's session remains active
      const revokedRoles = originalRoles.map((r) =>
        r.role === 'tl' ? { ...r, actions: ['VIEW'] } : r
      );
      const saveRevoke = await apiRequest(tokens.owner.token, 'PUT', '/api/settings/roles', {
        rolePermissions: revokedRoles,
      });
      assert.equal(saveRevoke.status, 200, `Owner role update must succeed, got ${saveRevoke.status}`);

      // Verify Priya's existing session token immediately reflects revoked EffectiveAccessProfile
      const meAfterRevoke = await apiRequest(tokens.tl.token, 'GET', '/api/auth/me');
      assert.equal(meAfterRevoke.status, 200);
      assert.equal(
        meAfterRevoke.data?.effectiveAccess?.capabilities?.edit,
        false,
        'Revoked EDIT must immediately reflect as capabilities.edit=false on /api/auth/me'
      );

      // Verify Priya's existing token is immediately blocked (403) from mutating her own team's lead
      const mutateAfterRevoke = await apiRequest(tokens.tl.token, 'PUT', `/api/leads/${targetLead.id}`, {
        version: targetLead.version ?? 1,
        notes: 'must-not-persist-after-live-revocation',
      });
      assert.equal(
        mutateAfterRevoke.status,
        403,
        `PUT /api/leads/:id after live permission revocation must return 403, got ${mutateAfterRevoke.status}`
      );
    } finally {
      // Always restore original role permissions
      await apiRequest(tokens.owner.token, 'PUT', '/api/settings/roles', {
        rolePermissions: originalRoles,
      });
    }

    // Confirm restored profile is live immediately
    const meRestored = await apiRequest(tokens.tl.token, 'GET', '/api/auth/me');
    assert.equal(meRestored.data?.effectiveAccess?.capabilities?.edit, true, 'Restored TL EDIT must immediately return true');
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

        // 8. Return to desktop & clean logout (for telecaller, also verify sibling-tab Account Menu & cross-tab Sign Out mirroring browser-ui.ts)
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.waitForTimeout(300);
        if (spec.role === 'telecaller') {
          const sibling = await context.newPage();
          sibling.setDefaultTimeout(15000);
          try {
            await sibling.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
            await sibling.getByRole('button', { name: 'User account and role menu' }).waitFor({ state: 'visible' });
            await sibling.getByRole('button', { name: 'User account and role menu' }).click();
            await sibling.locator('#btn-open-account-security').waitFor({ state: 'visible' });
            await sibling.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
            await sibling.locator('#login-email-input').waitFor({ state: 'visible' });
            await page.locator('#login-email-input').waitFor({ state: 'visible' });
          } finally {
            await sibling.close();
          }
        } else {
          await browserSignOut(page);
        }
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
