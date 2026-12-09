import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { totpAt } from '../../server/security/totp';
import type { Express } from 'express';
import { mountProductionUi } from '../../server/routes/productionUi';
import { createServer } from 'node:https';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
      const browser = await chromium.launch({headless:true});
      try {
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
        await page.locator('#login-email-input').fill('amit@telecrm.in');
        await page.locator('#login-password-input').fill(password);
        await page.locator('#btn-login-submit').click();
        await page.getByText('Account security',{exact:true}).waitFor({state:'visible'});
        await page.reload();
        await page.getByText('Account security',{exact:true}).waitFor({state:'visible'});
        const sibling = await context.newPage();
        sibling.setDefaultTimeout(15000);
        await sibling.goto(base);
        await sibling.getByText('Account security',{exact:true}).waitFor({state:'visible'});
        await sibling.getByRole('button',{name:'User account and role menu'}).click();
        await sibling.getByRole('button',{name:'Sign Out',exact:true}).click();
        await sibling.locator('#login-email-input').waitFor({state:'visible'});
        await page.locator('#login-email-input').waitFor({state:'visible'});
        await page.reload();
        await page.locator('#login-email-input').waitFor({state:'visible'});
        await context.close();

        const ownerContext = await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1280,height:900}});
        const owner = await ownerContext.newPage();
        owner.setDefaultTimeout(15000);
        await owner.goto(base);
        await owner.locator('#login-email-input').fill('rahul@telecrm.in');
        await owner.locator('#login-password-input').fill(password);
        await owner.locator('#btn-login-submit').click();
        await owner.getByRole('heading',{name:'Authenticator setup required'}).waitFor({state:'visible'});
        await owner.getByRole('button',{name:'Sign out',exact:true}).click();
        await owner.locator('#login-email-input').waitFor({state:'visible'});
        await ownerContext.close();
        console.log('RUNTIME_TEST_PASS: Chromium production CSP, synthetic login, reload, cross-tab logout and privileged setup screen');

        const email = process.env.DP_BROWSER_MFA_FIXTURE_EMAIL || '';
        assert.ok(/^dp-mfa-test-[a-f0-9]+@example\.test$/.test(email));
        const firstContext = await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1280,height:900}});
        const first = await firstContext.newPage();
        first.setDefaultTimeout(15000);
        await first.goto(base);
        await syntheticSignIn(first,email,password);
        await first.getByRole('heading',{name:'Authenticator setup required'}).waitFor({state:'visible'});
        const enrolled = await enrollSyntheticAuthenticator(first,password);
        await syntheticSignIn(first,email,password,totpAt(enrolled.secret,enrolled.counter+1));
        await first.getByText('Account security',{exact:true}).waitFor({state:'visible'});
        const recoveryContext = await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1280,height:900}});
        const recovery = await recoveryContext.newPage();
        recovery.setDefaultTimeout(15000);
        await recovery.goto(base);
        await syntheticSignIn(recovery,email,password,enrolled.recoveryCodes[0]);
        await recovery.getByRole('heading',{name:'Authenticator setup required'}).waitFor({state:'visible'});
        // Recovery revokes the original browser's session, even across contexts.
        await first.reload();
        await first.locator('#login-email-input').waitFor({state:'visible'});
        await firstContext.close();
        const replaced = await enrollSyntheticAuthenticator(recovery,password);
        await syntheticSignIn(recovery,email,password,totpAt(replaced.secret,replaced.counter+1));
        await recovery.getByRole('button',{name:'User account and role menu'}).waitFor({state:'visible'});
        await recovery.getByRole('button',{name:'User account and role menu'}).click();
        await recovery.getByRole('button',{name:'Sign Out',exact:true}).click();
        await recovery.locator('#login-email-input').waitFor({state:'visible'});
        await recoveryContext.close();
        console.log('RUNTIME_TEST_PASS: Chromium production MFA lifecycle');
      } finally { await browser.close(); }
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve=>server.close(()=>resolve()));
    }
  } finally { rmSync(folder,{recursive:true,force:true}); }
}

/** Generates authenticator responses exclusively for the dedicated ephemeral
 * CI identity. No screenshot, trace, storage export or credential logging. */
async function enrollSyntheticAuthenticator(page: Page, password: string) {
  await page.getByLabel('Current password').fill(password);
  await assertMfaResponse(page, '/api/auth/mfa/start', 'Generate setup key');
  const setup = page.locator('details code');
  await setup.waitFor({state:'visible'});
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
  const counter = Math.floor(Date.now()/30000);
  await page.getByLabel('Current password').fill(password);
  await page.getByLabel('New authenticator code').fill(totpAt(secret,counter));
  await assertMfaResponse(page, '/api/auth/mfa/confirm', 'Confirm authenticator');
  const acknowledge = page.getByRole('button',{name:'I saved the codes — sign in again'});
  await acknowledge.waitFor({state:'visible'});
  const recoveryCodes = await page.locator('details ul li').allTextContents();
  assert.equal(recoveryCodes.length,8);
  assert.ok(recoveryCodes.every(value=>/^[a-f0-9]{32}$/.test(value)));
  await acknowledge.click();
  await page.locator('#login-email-input').waitFor({state:'visible'});
  return { secret, counter, recoveryCodes };
}
async function syntheticSignIn(page: Page, email: string, password: string, code?: string) {
  await page.locator('#login-email-input').fill(email);
  await page.locator('#login-password-input').fill(password);
  if (code) await page.locator('#login-mfa-code').fill(code);
  await page.locator('#btn-login-submit').click();
}

// Log only a fixed operation name and HTTP status, never request/response bodies.
async function assertMfaResponse(page: Page, endpoint: string, button: string) {
  try {
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === endpoint && r.request().method() === 'POST'),
      page.getByRole('button', { name: button, exact: true }).click()
    ]);
    if (response.status() !== 200) {
      console.log('RUNTIME_TEST_FAIL: Chromium ' + endpoint + ' HTTP ' + response.status());
      throw new Error('MFA operation failed');
    }
  } catch (error) {
    console.log('RUNTIME_TEST_FAIL: Chromium ' + endpoint + ' did not complete successfully');
    throw error;
  }
}
