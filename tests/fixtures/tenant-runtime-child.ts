// Subprocess: production-mode, independent restricted login credentials.
import assert from 'node:assert/strict';
import { db, withTenantTransaction, verifyRuntimeDatabaseRoles, closeDatabaseConnections } from '../../server/db/client';
import { leads } from '../../server/db/schema';
import { eq } from 'drizzle-orm';
import { app, configureApp } from '../../server';

async function main() {
  if (process.env.DP_TEST_EXPECT_UNSAFE_ROLE === 'true') {
    await assert.rejects(verifyRuntimeDatabaseRoles(), /Unsafe runtime database role or missing RLS migration/);
    console.log('RUNTIME_TEST_PASS: owner rejected');
    return;
  }
  let stage = 'runtime role validation';
  try {
    await verifyRuntimeDatabaseRoles();
    stage = 'control raw-data denial';
    await assert.rejects(db.select().from(leads));
    stage = 'production HTTP startup';
    await configureApp(app);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const base = 'http://127.0.0.1:' + address.port;
      const request = async (p: string, token?: string, body?: object) => {
        const response = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
        return { status: response.status, data: await response.json() };
      };
      const password = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';
      stage = 'production tenant login';
      const login = await request('/api/auth/login', undefined, { email: 'amit@telecrm.in', password });
      assert.equal(login.status, 200);
      stage = 'production tenant lead query';
      const list = await request('/api/leads', login.data.token);
      assert.equal(list.status, 200);
      assert.ok(list.data.length > 0 && list.data.every((r: any) => r.tenantId === login.data.user.tenantId && r.assignedRepId === login.data.user.id));
      stage = 'production cross-tenant query';
      await withTenantTransaction(login.data.user.tenantId, login.data.user.id, async tx => {
        assert.equal((await tx.select().from(leads).where(eq(leads.tenantId, 'tenant-zenith'))).length, 0);
      });
      const denied = await request('/api/leads/lead-zen-201', login.data.token);
      assert.equal(denied.status, 403);
      stage = 'production privileged enrollment boundary';
      const owner = await request('/api/auth/login', undefined, { email: 'rahul@telecrm.in', password });
      assert.equal(owner.status, 200);
      assert.equal(owner.data.securityContext.mfaSetupOnly, true);
      assert.equal((await request('/api/leads', owner.data.token)).status, 403);
      if (process.env.DP_BROWSER_E2E === 'true') {
        stage = 'Chromium built-UI smoke';
        const { verifyBuiltUi } = await import('./browser-ui');
        await verifyBuiltUi(app);
      }
      console.log('RUNTIME_TEST_PASS: distinct restricted roles and production HTTP');
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  } catch { console.log('RUNTIME_TEST_FAIL: ' + stage); process.exitCode = 1; }
}
main().catch(() => { console.log('RUNTIME_TEST_FAIL: unexpected'); process.exitCode = 1; }).finally(async () => { await closeDatabaseConnections(); process.exit(process.exitCode || 0); });
