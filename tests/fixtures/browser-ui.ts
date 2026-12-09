import assert from 'node:assert/strict';
import { chromium } from 'playwright';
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
      } finally { await browser.close(); }
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve=>server.close(()=>resolve()));
    }
  } finally { rmSync(folder,{recursive:true,force:true}); }
}
