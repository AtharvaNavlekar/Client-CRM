import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_ROUTES,
  normalizeRoutePath,
  resolveRouteFromPath,
  getPathForView,
  getDocumentTitleForView,
  canAccessView,
} from '../src/utils/navigation';
import type { SecurityContext } from '../src/types';

const ROOT_DIR = process.cwd();
const SRC_DIR = path.join(ROOT_DIR, 'src');

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, passed: true });
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err?.message || String(err) });
    console.error(`  FAIL  ${name}: ${err?.message || err}`);
  }
}

function collectFiles(dir: string, exts = ['.ts', '.tsx', '.css']): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  assert.equal(clean.length, 6, `Expected 6-char hex color, got: ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseCssBlockVars(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  assert.ok(match, `Missing CSS block for selector ${selector}`);
  const vars: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const m = line.match(/(--[a-zA-Z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

console.log('\n=== DP-UX Frontend, Accessibility & Product Integrity Test Suite ===\n');

// ---------------------------------------------------------------------------
// 1. URL Routing & RBAC View Guards (DP-UX-004)
// ---------------------------------------------------------------------------
runTest('1. Route normalization strips query params, hashes, and trailing slashes', () => {
  assert.equal(normalizeRoutePath('/leads/?phone=9999999999#top'), '/leads');
  assert.equal(normalizeRoutePath('/Loan-Products///'), '/loan-products');
  assert.equal(normalizeRoutePath('/'), '/');
  assert.equal(normalizeRoutePath(''), '/');
});

runTest('2. All canonical CRM routes resolve bidirectionally without PII in paths', () => {
  assert.ok(APP_ROUTES.length >= 14, 'Expected at least 14 registered CRM routes');
  for (const route of APP_ROUTES) {
    assert.ok(route.path.startsWith('/'), `Route path must start with /: ${route.path}`);
    assert.ok(!route.path.includes('?'), `Route path must not embed query params: ${route.path}`);
    assert.equal(getPathForView(route.view), route.path);
    const resolved = resolveRouteFromPath(route.path);
    assert.equal(resolved.view, route.view);
    assert.equal(resolved.isNotFound, false);
  }
  // Legacy /whatsapp alias resolves cleanly to whatsapp view on /messages
  const alias = resolveRouteFromPath('/whatsapp');
  assert.equal(alias.view, 'whatsapp');
  assert.equal(alias.path, '/messages');
  assert.equal(alias.isNotFound, false);
});

runTest('3. Unknown routes resolve to Not Found state and root resolves to default view', () => {
  const root = resolveRouteFromPath('/', 'leads');
  assert.equal(root.isRoot, true);
  assert.equal(root.isNotFound, false);
  assert.equal(root.view, 'leads');

  const unknown = resolveRouteFromPath('/non-existent-crm-page');
  assert.equal(unknown.isNotFound, true);
  assert.equal(unknown.view, null);
  assert.equal(getDocumentTitleForView(null, true), 'Page Not Found · DialPulse Client CRM');
  assert.equal(getDocumentTitleForView('loan-products', false), 'Loan Products · DialPulse Client CRM');
});

runTest('4. Route RBAC guard restricts /platform to platform staff while allowing tenant views', () => {
  const tenantCtx: SecurityContext = {
    actorUserId: 'usr-1',
    actorRole: 'owner',
    tenantId: 'tenant-apex',
    isPlatformStaff: false,
    impersonating: false,
    sessionId: 'sess-1',
    mfaSetupOnly: false,
    requestId: 'req-1',
    ipAddress: '127.0.0.1',
  };
  const platformCtx: SecurityContext = {
    actorUserId: 'usr-plat-admin',
    actorRole: 'platform_admin',
    isPlatformStaff: true,
    impersonating: false,
    sessionId: 'sess-2',
    mfaSetupOnly: false,
    requestId: 'req-2',
    ipAddress: '127.0.0.1',
  };

  assert.equal(canAccessView('platform', tenantCtx), false);
  assert.equal(canAccessView('platform', platformCtx), true);
  assert.equal(canAccessView('leads', tenantCtx), true);
  assert.equal(canAccessView('loan-products', tenantCtx), true);
});

// ---------------------------------------------------------------------------
// 2. WCAG 2.2 AA Design Token Contrast Verification (DP-UX-001 & DP-UX-003)
// ---------------------------------------------------------------------------
runTest('5. Light theme semantic tokens meet WCAG 2.2 AA contrast ratios (>=4.5:1 text, >=3.0:1 outline)', () => {
  const css = readRel('src/index.css');
  const light = parseCssBlockVars(css, ':root');

  const textPairs: [string, string, number][] = [
    ['--md-sys-color-primary', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-primary', '--md-sys-color-primary', 4.5],
    ['--md-sys-color-on-primary-container', '--md-sys-color-primary-container', 4.5],
    ['--md-sys-color-on-surface', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-surface-variant', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-error', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-error-container', '--md-sys-color-error-container', 4.5],
    ['--md-sys-color-success', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-success-container', '--md-sys-color-success-container', 4.5],
    ['--md-sys-color-warning', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-warning-container', '--md-sys-color-warning-container', 4.5],
    ['--md-sys-color-info', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-info-container', '--md-sys-color-info-container', 4.5],
    ['--md-sys-color-outline', '--md-sys-color-surface', 3.0],
  ];

  for (const [fgVar, bgVar, minRatio] of textPairs) {
    assert.ok(light[fgVar], `Missing light token ${fgVar}`);
    assert.ok(light[bgVar], `Missing light token ${bgVar}`);
    const ratio = contrastRatio(light[fgVar], light[bgVar]);
    assert.ok(
      ratio >= minRatio,
      `Light token contrast ${fgVar} (${light[fgVar]}) on ${bgVar} (${light[bgVar]}) = ${ratio.toFixed(2)}:1 < ${minRatio}:1`
    );
  }
});

runTest('6. Dark theme semantic tokens meet WCAG 2.2 AA contrast ratios (>=4.5:1 text, >=3.0:1 outline)', () => {
  const css = readRel('src/index.css');
  const dark = parseCssBlockVars(css, '.dark');

  const darkPairs: [string, string, number][] = [
    ['--md-sys-color-primary', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-primary', '--md-sys-color-primary', 4.5],
    ['--md-sys-color-on-primary-container', '--md-sys-color-primary-container', 4.5],
    ['--md-sys-color-on-surface', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-surface-variant', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-error', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-error-container', '--md-sys-color-error-container', 4.5],
    ['--md-sys-color-success', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-success-container', '--md-sys-color-success-container', 4.5],
    ['--md-sys-color-warning', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-warning-container', '--md-sys-color-warning-container', 4.5],
    ['--md-sys-color-info', '--md-sys-color-surface', 4.5],
    ['--md-sys-color-on-info-container', '--md-sys-color-info-container', 4.5],
    ['--md-sys-color-outline', '--md-sys-color-surface', 3.0],
  ];

  for (const [fgVar, bgVar, minRatio] of darkPairs) {
    assert.ok(dark[fgVar], `Missing dark token ${fgVar}`);
    assert.ok(dark[bgVar], `Missing dark token ${bgVar}`);
    const ratio = contrastRatio(dark[fgVar], dark[bgVar]);
    assert.ok(
      ratio >= minRatio,
      `Dark token contrast ${fgVar} (${dark[fgVar]}) on ${bgVar} (${dark[bgVar]}) = ${ratio.toFixed(2)}:1 < ${minRatio}:1`
    );
  }
});

// ---------------------------------------------------------------------------
// 3. Product Integrity & Truthful UI Guards (DP-UX-002 & DP-UX-006)
// ---------------------------------------------------------------------------
runTest('7. Zero native browser blocking dialogs (window.alert/confirm/prompt) in src/', () => {
  const files = collectFiles(SRC_DIR, ['.ts', '.tsx']);
  const forbidden = /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/;
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT_DIR, file);
    assert.ok(!forbidden.test(content), `Found forbidden native dialog call in ${rel}`);
  }
});

runTest('8. Zero simulated connections, fake status indicators, or legacy TeleCRM strings in active UI', () => {
  const files = collectFiles(SRC_DIR, ['.ts', '.tsx']).filter(
    (f) => !f.endsWith('leaderboardData.ts')
  );

  const forbiddenLiterals = [
    'DialPulse Realty',
    'openTicketsCount={1}',
    'Live Engine Active',
    'Meta Cloud API Connected',
    '0 Violations',
    'fbConnected',
    'sheetsConnected',
    '#DP-89201',
    'Broadcast queued for',
    'Download Archive (Simulated)',
    'TeleCRM 2.0',
    'TeleCRM In-App Telecaller',
    'MOCK_LEADERBOARD',
    'VERIFIED_CALL_STATS',
    'Zero Silent Drops',
  ];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT_DIR, file);
    for (const needle of forbiddenLiterals) {
      assert.ok(
        !content.includes(needle),
        `Found forbidden simulated/hardcoded literal "${needle}" in ${rel}`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Accessibility & Architectural Contracts (DP-UX-001, DP-UX-004, DP-UX-008)
// ---------------------------------------------------------------------------
runTest('9. App shell enforces skip-to-main link, main landmark, route code splitting, and History API routing', () => {
  const app = readRel('src/App.tsx');
  assert.ok(app.includes('href="#main-content"'), 'App.tsx must include skip-to-main link');
  assert.ok(app.includes('id="main-content"'), 'App.tsx must include #main-content landmark');
  assert.ok(app.includes('aria-live="polite"'), 'App.tsx must announce route transitions');
  assert.ok(app.includes('lazy(() =>'), 'App.tsx must use React.lazy route-level code splitting');
  assert.ok(app.includes('<Suspense'), 'App.tsx must wrap lazy routes in Suspense');
  assert.ok(app.includes("window.addEventListener('popstate'"), 'App.tsx must listen to History API popstate');
  assert.ok(!app.includes('openTicketsCount={1}'), 'App.tsx must not hardcode openTicketsCount={1}');
});

runTest('10. Modal focus trap, Kanban keyboard movement, dropdown ARIA, and mobile nav labels are hardened', () => {
  const focusTrap = readRel('src/utils/useModalFocusTrap.ts');
  assert.ok(focusTrap.includes('activeModalStack'), 'useModalFocusTrap must track nested modal stack');
  assert.ok(focusTrap.includes('scrollLockCount'), 'useModalFocusTrap must ref-count body scroll locks');

  const dialog = readRel('src/components/ui/Dialog.tsx');
  assert.ok(dialog.includes('useModalFocusTrap(isOpen, onClose'), 'Dialog must pass (isOpen, onClose) to useModalFocusTrap');
  assert.ok(dialog.includes('useId()'), 'Dialog must generate unique ARIA IDs via useId()');

  const bottomSheet = readRel('src/components/common/BottomSheet.tsx');
  assert.ok(bottomSheet.includes('useModalFocusTrap'), 'BottomSheet must integrate useModalFocusTrap');

  const dropdown = readRel('src/components/common/MaterialDropdown.tsx');
  assert.ok(dropdown.includes('aria-activedescendant'), 'MaterialDropdown must expose aria-activedescendant');
  assert.ok(dropdown.includes('aria-controls'), 'MaterialDropdown must expose aria-controls');

  const leadCard = readRel('src/components/pipeline/LeadCard.tsx');
  assert.ok(
    !leadCard.includes('lg:hidden') || !leadCard.match(/lg:hidden[^>]*stage/i),
    'LeadCard keyboard stage selector must not be hidden on desktop'
  );
  assert.ok(leadCard.includes('ariaLabel={`Move ${lead.name} to stage`}'), 'LeadCard must have accessible stage selector');

  const bottomNav = readRel('src/components/layout/BottomNavBar.tsx');
  const navConfig = readRel('src/utils/navigation.ts');
  assert.ok(
    bottomNav.includes("label: 'Messages'") || navConfig.includes("label: 'Messages'"),
    'Mobile bottom navigation must use unified "Messages" label'
  );
  assert.ok(!bottomNav.includes("label: 'Chat'") && !navConfig.includes("label: 'Chat'"), 'Mobile bottom navigation must not use inconsistent "Chat" label');

  const sidebar = readRel('src/components/layout/Sidebar.tsx');
  assert.ok(sidebar.includes('useModalFocusTrap'), 'Sidebar mobile drawer must trap focus');
  assert.ok(!sidebar.includes("badgeText: 'Official API'"), 'Sidebar must not show fake Official API badge');
  assert.ok(!sidebar.includes("badgeText: 'Active'"), 'Sidebar must not show hardcoded Active badge');

  const prefModal = readRel('src/components/compliance/LeadPreferencePortalModal.tsx');
  assert.ok(prefModal.includes('useModalFocusTrap'), 'LeadPreferencePortalModal must use focus trap');
  assert.ok(prefModal.includes('role="dialog"'), 'LeadPreferencePortalModal must declare role="dialog"');
});

runTest('11. CSS includes skip-to-main utility, focus-not-obscured scroll margins, and reduced motion rules', () => {
  const css = readRel('src/index.css');
  assert.ok(css.includes('.skip-to-main'), 'src/index.css must define .skip-to-main utility');
  assert.ok(css.includes('scroll-margin-top'), 'src/index.css must define scroll-margin-top for WCAG 2.4.11 focus not obscured');
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'src/index.css must honor prefers-reduced-motion');
});

runTest('12. CSV exports neutralize spreadsheet formulas and gate lead export/import behind RBAC policy', () => {
  const leadsList = readRel('src/components/leads/LeadsListView.tsx');
  assert.ok(leadsList.includes("can('leads:export')"), 'LeadsListView must gate CSV export behind leads:export policy');
  assert.ok(leadsList.includes("can('leads:import')"), 'LeadsListView must gate CSV import behind leads:import policy');
  assert.ok(leadsList.includes("api.exportLeads('csv'"), 'LeadsListView must route CSV exports through audited server api.exportLeads');
  assert.ok(!leadsList.includes("type: 'text/csv"), 'LeadsListView must not perform un-audited client-side CSV Blob exports');

  const activityLogs = readRel('src/components/audit/ActivityLogsView.tsx');
  assert.ok(activityLogs.includes('/^[=+\\-@\\t\\r]/'), 'ActivityLogsView CSV export must neutralize spreadsheet formula prefixes');

  const leaderboard = readRel('src/components/leaderboard/LeaderboardView.tsx');
  assert.ok(leaderboard.includes('/^[=+\\-@\\t\\r]/'), 'LeaderboardView CSV export must neutralize spreadsheet formula prefixes');

  const bulkImport = readRel('src/components/pipeline/BulkImportModal.tsx');
  assert.ok(!bulkImport.includes('telecrm_sample_leads_india.csv'), 'BulkImportModal must not use legacy telecrm filename');
  assert.ok(bulkImport.includes('URL.revokeObjectURL'), 'BulkImportModal must revoke Blob URLs after download');
});

const failed = results.filter((r) => !r.passed);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.\n`);
if (failed.length > 0) {
  process.exit(1);
}
