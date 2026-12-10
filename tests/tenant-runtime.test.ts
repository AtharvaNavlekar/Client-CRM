import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { hashPasswordAsync } from '../server/security/passwords';
import { and, eq, sql } from 'drizzle-orm';
import { db, queryClient, closeDatabaseConnections } from '../server/db/client';
import { leads, users, tenants, tenantSettings, sessions } from '../server/db/schema';

test('live production role separation and concurrent HTTP permission revocation', async () => {
  const suffix = randomBytes(6).toString('hex');
  const controlRole = 'dp_test_control_' + suffix, tenantRole = 'dp_test_tenant_' + suffix;
  const controlPassword = randomBytes(24).toString('hex'), tenantPassword = randomBytes(24).toString('hex');
  let controlCreated = false, tenantCreated = false, fixtureCreated = false;
  const browserFixtureId = 'dp-mfa-test-' + suffix;
  const browserFixtureEmail = browserFixtureId + '@example.test';
  const browserEnabled = process.env.DP_BROWSER_E2E === 'true';
  try {
    // Only ephemeral CI roles, no real credentials or identities.
    const ownerUrl = new URL(process.env.DATABASE_URL!);
    const roleUrl = (user: string, pass: string) => { const url = new URL(ownerUrl); url.username = user; url.password = pass; return url.toString(); };
    await queryClient.unsafe(`CREATE ROLE "${controlRole}" LOGIN INHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD '${controlPassword}'`);
    controlCreated = true;
    await queryClient.unsafe(`CREATE ROLE "${tenantRole}" LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD '${tenantPassword}'`);
    tenantCreated = true;
    await queryClient.unsafe(`GRANT dialpulse_control_runtime TO "${controlRole}"`);
    await queryClient.unsafe(`GRANT dialpulse_tenant_runtime TO "${tenantRole}"`);
    if (browserEnabled) {
      assert.equal(process.env.CI, 'true');
      assert.match(ownerUrl.pathname, /^\/dialpulse_ci_/);
      const fixturePassword = process.env.DIALPULSE_DEV_DEMO_PASSWORD;
      assert.ok(fixturePassword, 'Synthetic test password required');
      await db.insert(users).values({ id: browserFixtureId, email: browserFixtureEmail, name: 'Synthetic MFA fixture', role: 'owner', tenantId: 'tenant-apex', isPlatformStaff: false, passwordHash: await hashPasswordAsync(fixturePassword) });
      fixtureCreated = true;
    }
    const child = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'tests', 'fixtures', 'tenant-runtime-child.ts')], {
      env: { ...process.env, NODE_ENV: 'production', K_SERVICE: '', DIALPULSE_NO_AUTOSTART: 'true', DATABASE_URL: roleUrl(controlRole, controlPassword), TENANT_DATABASE_URL: roleUrl(tenantRole, tenantPassword), SKIP_DEV_PROVISIONING: 'true', RATE_LIMIT_STORE: 'memory', RATE_LIMIT_REQUIRE_REDIS: 'false', DP_BROWSER_MFA_FIXTURE_EMAIL: browserFixtureEmail },
      encoding: 'utf8', timeout: browserEnabled ? (process.env.DP_ZAP_BASELINE === 'true' ? 420000 : 180000) : 45000
    });
    // Do not include subprocess diagnostics that might contain credentials.
    assert.equal(child.status, 0, 'Restricted production database/HTTP verification failed: ' + (child.stdout || '').split('\n').filter(x => /^RUNTIME_TEST_(PASS|FAIL)/.test(x)).join(' '));
    assert.match(child.stdout, /RUNTIME_TEST_PASS/);
    if (browserEnabled) assert.match(child.stdout, /RUNTIME_TEST_PASS: Chromium production MFA lifecycle/);
    if (process.env.DP_ZAP_BASELINE === 'true') {
      const summary = (child.stdout || '').split('\n').find(line => /^RUNTIME_TEST_PASS: ZAP passive DAST: high=0 medium=\d+ low=\d+ info=\d+$/.test(line));
      assert.ok(summary, 'Mandatory passive DAST evidence missing');
      console.log(summary);
      const rules = (child.stdout || '').split('\n').find(line => /^RUNTIME_TEST_PASS: ZAP rule counts \{[\d\s":{},\-]*\}$/.test(line));
      assert.ok(rules, 'Missing sanitized ZAP rule evidence');
      console.log(rules);
      const categories = (child.stdout || '').split('\n').find(line => /^RUNTIME_TEST_PASS: ZAP response categories \{[a-z\d\s":{},\-]*\}$/.test(line));
      assert.ok(categories, 'Missing sanitized ZAP response category evidence');
      console.log(categories);
    }
    const unsafe = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'tests', 'fixtures', 'tenant-runtime-child.ts')], {
      env: { ...process.env, NODE_ENV: 'production', K_SERVICE: '', DIALPULSE_NO_AUTOSTART: 'true', TENANT_DATABASE_URL: roleUrl(tenantRole, tenantPassword), SKIP_DEV_PROVISIONING: 'true', RATE_LIMIT_STORE: 'memory', RATE_LIMIT_REQUIRE_REDIS: 'false', DP_TEST_EXPECT_UNSAFE_ROLE: 'true' }, encoding: 'utf8', timeout: 15000
    });
    assert.equal(unsafe.status, 0, 'Production startup guard did not reject owner credentials');
    assert.match(unsafe.stdout, /RUNTIME_TEST_PASS: owner rejected/);

    const [actor] = await db.select().from(users).where(eq(users.email, 'priya@telecrm.in'));
    assert.ok(actor?.tenantId && actor.teamId);
    const tenantId = actor.tenantId!;
    const [lead] = await db.select().from(leads).where(and(eq(leads.tenantId, tenantId), eq(leads.teamId, actor.teamId!))).limit(1);
    assert.ok(lead);
    const url = process.env.TEST_URL || 'http://127.0.0.1:3000';
    const login = await fetch(url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: actor.email, password: process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123' }) });
    assert.equal(login.status, 200);
    const { token } = await login.json();
    const [original] = await db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId));
    let pending: Promise<Response> | undefined;
    try {
      await db.transaction(async tx => {
        await tx.select().from(tenants).where(eq(tenants.id, tenantId)).for('update');
        const [row] = await tx.execute(sql`select pg_backend_pid() as pid`);
        const blocker = Number((row as any).pid);
        pending = fetch(url + '/api/leads/' + lead.id, { method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ version: lead.version, notes: 'must not persist after revocation' }) });
        const deadline = Date.now() + 10000;
        let blocked = false;
        while (Date.now() < deadline) {
          const [wait] = await db.execute(sql`select exists(select 1 from pg_stat_activity where ${blocker} = any(pg_blocking_pids(pid))) as blocked`);
          if ((wait as any).blocked) { blocked = true; break; }
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        assert.ok(blocked, 'HTTP mutation must wait for tenant authorization lock');
        const settings = { ...((original?.settings || {}) as object), rolePermissions: [{ role: actor.role, scope: 'TEAM', actions: ['VIEW'], requiresApproval: [] }] };
        await tx.insert(tenantSettings).values({ tenantId, settings }).onConflictDoUpdate({ target: tenantSettings.tenantId, set: { settings } });
      });
      assert.equal((await pending!).status, 403);
      const [after] = await db.select().from(leads).where(eq(leads.id, lead.id));
      assert.equal(after.notes, lead.notes);
      assert.equal(after.version, lead.version);
    } finally {
      if (pending) await pending.catch(() => {});
      if (original) await db.update(tenantSettings).set({ settings: original.settings }).where(eq(tenantSettings.tenantId, tenantId));
      else await db.delete(tenantSettings).where(eq(tenantSettings.tenantId, tenantId));
    }
  } finally {
    if (fixtureCreated) {
      await db.delete(sessions).where(eq(sessions.userId,browserFixtureId));
      await db.delete(users).where(eq(users.id,browserFixtureId));
    }
    if (tenantCreated) await queryClient.unsafe(`DROP ROLE "${tenantRole}"`);
    if (controlCreated) await queryClient.unsafe(`DROP ROLE "${controlRole}"`);
    await closeDatabaseConnections();
  }
});
