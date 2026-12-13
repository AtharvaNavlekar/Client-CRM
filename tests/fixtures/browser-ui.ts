import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { totpAt } from '../../server/security/totp';
import type { Express } from 'express';
import { mountProductionUi } from '../../server/routes/productionUi';
import { createServer } from 'node:https';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { chmodSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function verifyBuiltUi(app: Express) {
  assert.equal(process.env.CI, 'true', 'Synthetic CI browser test only');
  const folder = mkdtempSync(path.join(tmpdir(), 'dp-browser-'));
  try {
    const key = path.join(folder,'key.pem'), cert = path.join(folder,'cert.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',key,'-out',cert],{stdio:'ignore',timeout:15000});
    mountProductionUi(app);
    const server = createServer({key:readFileSync(key),cert:readFileSync(cert)},app);
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const base = 'https://127.0.0.1:' + address.port;
      let browserStage = 'passive-dast';
      // Passive scanner receives no user credentials, source tree or environment secrets.
      // The fixture is already constrained to synthetic CI and loopback HTTPS.
      if (process.env.DP_ZAP_BASELINE === 'true') await verifyPassiveDast(base);
      browserStage = 'browser-launch';
      const browser = await chromium.launch({headless:true});
      try {
        browserStage = 'csp-and-login-page';
        const context = await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1280,height:900}});
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        const response = await page.goto(base);
        assert.equal(response?.status(),200);
        assert.match(response?.headers()['content-security-policy'] || '', /script-src 'self'(?:;|$)/);
        await page.locator('#login-email-input').waitFor({state:'visible'});
        // Use the existing isolated, synthetic development fixture only.
        // Do not intercept, persist, or log authentication responses or credentials.
        const password = process.env.DIALPULSE_DEV_DEMO_PASSWORD!;
        assert.ok(password);
        browserStage = 'telecaller-login-and-reload';
        await page.locator('#login-email-input').fill('amit@telecrm.in');
        await page.locator('#login-password-input').fill(password);
        await page.locator('#btn-login-submit').click();
        await page.getByRole('button', { name: 'User account and role menu' }).waitFor({ state: 'visible' });
        await page.reload();
        await page.getByRole('button', { name: 'User account and role menu' }).waitFor({ state: 'visible' });
        browserStage = 'telecaller-cross-tab-logout';
        const sibling = await context.newPage();
        sibling.setDefaultTimeout(15000);
        await sibling.goto(base);
        await sibling.getByRole('button', { name: 'User account and role menu' }).waitFor({ state: 'visible' });
        await sibling.getByRole('button', { name: 'User account and role menu' }).click();
        await sibling.locator('#btn-open-account-security').waitFor({ state: 'visible' });
        await sibling.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
        await sibling.locator('#login-email-input').waitFor({ state: 'visible' });
        await page.locator('#login-email-input').waitFor({ state: 'visible' });
        await page.reload();
        await page.locator('#login-email-input').waitFor({ state: 'visible' });
        await context.close();

        browserStage = 'privileged-mfa-setup-screen';
        const ownerContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
        const owner = await ownerContext.newPage();
        owner.setDefaultTimeout(15000);
        await owner.goto(base);
        await owner.locator('#login-email-input').fill('rahul@telecrm.in');
        await owner.locator('#login-password-input').fill(password);
        await owner.locator('#btn-login-submit').click();
        await owner.getByRole('heading', { name: 'Authenticator setup required' }).waitFor({ state: 'visible' });
        await owner.getByRole('button', { name: 'Sign out', exact: true }).click();
        await owner.locator('#login-email-input').waitFor({ state: 'visible' });
        await ownerContext.close();
        console.log('RUNTIME_TEST_PASS: Chromium production CSP, synthetic login, reload, cross-tab logout and privileged setup screen');

        browserStage = 'ephemeral-owner-initial-enrollment';
        const email = process.env.DP_BROWSER_MFA_FIXTURE_EMAIL || '';
        assert.ok(/^dp-mfa-test-[a-f0-9]+@example\.test$/.test(email));
        const firstContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
        const first = await firstContext.newPage();
        first.setDefaultTimeout(15000);
        await first.goto(base);
        await syntheticSignIn(first, email, password);
        await first.getByRole('heading', { name: 'Authenticator setup required' }).waitFor({ state: 'visible' });
        const enrolled = await enrollSyntheticAuthenticator(first, password, 'initial-enrollment');
        browserStage = 'ephemeral-owner-totp-login';
        await syntheticSignIn(first, email, password, totpAt(enrolled.secret, enrolled.counter + 1));
        await first.getByRole('button', { name: 'User account and role menu' }).waitFor({ state: 'visible' });
        browserStage = 'ephemeral-owner-recovery-login';
        const recoveryContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
        const recovery = await recoveryContext.newPage();
        recovery.setDefaultTimeout(15000);
        await recovery.goto(base);
        await syntheticSignIn(recovery, email, password, enrolled.recoveryCodes[0]);
        await recovery.getByRole('heading', { name: 'Authenticator setup required' }).waitFor({ state: 'visible' });
        browserStage = 'ephemeral-owner-cross-context-revocation';
        // Recovery revokes the original browser's session, even across contexts.
        await first.reload();
        await first.locator('#login-email-input').waitFor({ state: 'visible' });
        await firstContext.close();
        browserStage = 'ephemeral-owner-recovery-replacement';
        const replaced = await enrollSyntheticAuthenticator(recovery, password, 'recovery-replacement');
        browserStage = 'ephemeral-owner-replacement-totp-login';
        await syntheticSignIn(recovery, email, password, totpAt(replaced.secret, replaced.counter + 1));
        await recovery.getByRole('button', { name: 'User account and role menu' }).waitFor({ state: 'visible' });
        browserStage = 'ephemeral-owner-final-signout';
        await recovery.getByRole('button', { name: 'User account and role menu' }).click();
        await recovery.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
        await recovery.locator('#login-email-input').waitFor({ state: 'visible' });
        await recoveryContext.close();
        console.log('RUNTIME_TEST_PASS: Chromium production MFA lifecycle');
      } catch (error) {
        // Log only fixed sanitized stage identifiers, never credentials, tokens, secrets or customer data.
        console.log('RUNTIME_TEST_FAIL: Chromium stage=' + browserStage);
        throw error;
      } finally { await browser.close(); }
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve=>server.close(()=>resolve()));
    }
  } finally { rmSync(folder,{recursive:true,force:true}); }
}

/** Generates authenticator responses exclusively for the dedicated ephemeral
 * CI identity. No screenshot, trace, storage export or credential logging. */
async function enrollSyntheticAuthenticator(page: Page, password: string, phase: 'initial-enrollment' | 'recovery-replacement') {
  await page.getByLabel('Current password').fill(password);
  await assertMfaResponse(page, '/api/auth/mfa/start', 'Start authenticator setup', phase);
  const setup = page.getByTestId('mfa-setup-secret');
  await setup.waitFor({ state: 'visible' });
  const key = (await setup.textContent() || '').trim();
  if (!/^[A-Z2-7]{32}$/.test(key)) throw new Error('Invalid synthetic setup fixture');
  let bits = 0, acc = 0;
  const bytes: number[] = [];
  for (const symbol of key) {
    acc = (acc << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(symbol);
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((acc >>> bits) & 255); }
  }
  const secret = Buffer.from(bytes);
  const counter = Math.floor(Date.now() / 30000);
  await page.getByLabel('Current password').fill(password);
  await page.getByLabel('Authenticator or recovery code').fill(totpAt(secret, counter));
  await assertMfaResponse(page, '/api/auth/mfa/confirm', 'Confirm authenticator', phase);
  const acknowledge = page.getByRole('button', { name: 'Continue to sign in' });
  await acknowledge.waitFor({ state: 'visible' });
  const recoveryCodes = (await page.locator('[data-testid="mfa-recovery-codes"] li').allTextContents()).map((v) => v.trim());
  assert.equal(recoveryCodes.length, 8);
  assert.ok(recoveryCodes.every((value) => /^[a-f0-9]{32}$/.test(value)));
  await acknowledge.click();
  await page.locator('#login-email-input').waitFor({ state: 'visible' });
  return { secret, counter, recoveryCodes };
}
async function syntheticSignIn(page: Page, email: string, password: string, code?: string) {
  await page.locator('#login-email-input').fill(email);
  await page.locator('#login-password-input').fill(password);
  if (code) await page.locator('#login-mfa-code').fill(code);
  await page.locator('#btn-login-submit').click();
}

// Log only a fixed operation name and HTTP status, never request/response bodies.
async function assertMfaResponse(page: Page, endpoint: string, button: string, phase: 'initial-enrollment' | 'recovery-replacement') {
  try {
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === endpoint && r.request().method() === 'POST'),
      page.getByRole('button', { name: button, exact: true }).click()
    ]);
    if (response.status() !== 200) {
      console.log('RUNTIME_TEST_FAIL: Chromium ' + phase + ' ' + endpoint + ' HTTP ' + response.status());
      throw new Error('MFA operation failed');
    }
  } catch (error) {
    console.log('RUNTIME_TEST_FAIL: Chromium ' + phase + ' ' + endpoint + ' did not complete successfully');
    throw error;
  }
}


/** Bounded passive ZAP scan of the synthetic production-mode loopback UI.
 * Never accepts an external URL or passes auth tokens to the scanner. Reports
 * stay in temporary storage and only aggregate severity counts leave the fixture. */
async function verifyPassiveDast(base: string) {
  assert.equal(process.env.CI, 'true');
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/dialpulse_ci_/);
  assert.match(base, /^https:\/\/127\.0\.0\.1:\d+$/);
  const scratch = mkdtempSync(path.join(tmpdir(), 'dp-zap-'));
  const name = 'dp-zap-' + randomUUID();
  // Only this disposable, credential-free report directory is mounted.
  chmodSync(scratch, 0o777);
  try {
    const run = promisify(execFile);
    let exitCode = 0;
    try {
      await run('docker', ['run', '--rm', '--name', name, '--network', 'host',
        '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
        '--mount', 'type=bind,source=' + scratch + ',target=/zap/wrk',
        'ghcr.io/zaproxy/zaproxy@sha256:291e3fde81b6f4d6ee840e1d01d92bbe28eb153a263183c34b2caa6981651e3d',
        'zap-baseline.py', '-t', base, '-m', '1', '-T', '2', '-J', 'report.json', '-I', '-s'],
        { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code !== 1 && code !== 2) throw new Error('Passive DAST scanner execution failed');
      exitCode = code;
    }
    const report = JSON.parse(readFileSync(path.join(scratch, 'report.json'), 'utf8'));
    assert.ok(Array.isArray(report.site) && report.site.length > 0, 'Scanner report lacks site evidence');
    const counts = [0, 0, 0, 0];
    const ruleCounts = new Map<string, number>();
    const responseCategories = new Map<string, number>();
    for (const site of report.site) {
      assert.equal(site['@name'], base, 'Scanner report has an unexpected target');
      assert.ok(Array.isArray(site.alerts), 'Missing alert collection');
      for (const alert of site.alerts) {
        const risk = Number(alert.riskcode);
        assert.ok(Number.isInteger(risk) && risk >= 0 && risk <= 3, 'Unknown passive alert severity');
        counts[risk]++;
        const id = String(alert.alertRef ?? alert.pluginid ?? '');
        assert.match(id, /^\d{1,10}(?:-\d{1,5})?$/, 'Missing passive scanner rule identifier');
        const key = risk + ':' + id;
        ruleCounts.set(key, (ruleCounts.get(key) ?? 0) + 1);
        // Fixed categories only: no raw URL, query, header, evidence or response body.
        const instances = Array.isArray(alert.instances) ? alert.instances : [];
        for (const instance of instances.length ? instances : [{}]) {
          const category = syntheticResponseCategory(base, instance?.uri);
          const categoryKey = key + ':' + category;
          responseCategories.set(categoryKey, (responseCategories.get(categoryKey) ?? 0) + 1);
        }
      }
    }
    const summary = 'ZAP passive DAST: high=' + counts[3] + ' medium=' + counts[2] + ' low=' + counts[1] + ' info=' + counts[0];
    // Log only public scanner rule IDs and severity/count, never request data or locations.
    console.log('RUNTIME_TEST_PASS: ZAP rule counts ' + JSON.stringify(Object.fromEntries([...ruleCounts].sort())));
    console.log('RUNTIME_TEST_PASS: ZAP response categories ' + JSON.stringify(Object.fromEntries([...responseCategories].sort())));
    // High findings fail; medium/low findings require reviewer triage, not waiver.
    if (counts[3] !== 0 || exitCode === 1) {
      console.log('RUNTIME_TEST_FAIL: ' + summary);
      throw new Error('Passive DAST release gate failed');
    }
    console.log('RUNTIME_TEST_PASS: ' + summary);
  } catch {
    console.log('RUNTIME_TEST_FAIL: ZAP passive DAST incomplete or failed');
    throw new Error('Synthetic passive scan failed');
  } finally {
    try { execFileSync('docker', ['rm', '-f', name], {stdio:'ignore',timeout:10000}); } catch { /* --rm normally removed it */ }
    rmSync(scratch, { recursive: true, force: true });
  }
}

// Only fixed coarse response classes are exported from the synthetic scanner.
export function syntheticResponseCategory(base: string, raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return 'unknown';
  try {
    const url = new URL(raw);
    if (url.origin !== new URL(base).origin) return 'external';
    if (url.pathname === '/' || url.pathname === '/index.html') return 'document';
    if (url.pathname.startsWith('/assets/')) {
      if (/\.js$/i.test(url.pathname)) return 'script';
      if (/\.css$/i.test(url.pathname)) return 'stylesheet';
      return 'asset';
    }
    if (['/favicon.svg','/favicon.ico','/login-illustration.jpg'].includes(url.pathname)) return 'publicasset';
    if (url.pathname.startsWith('/api/') || url.pathname === '/metrics' || url.pathname.startsWith('/health/')) return 'api';
    return 'other';
  } catch { return 'unknown'; }
}
