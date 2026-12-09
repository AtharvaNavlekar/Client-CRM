import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db, withTenantTransaction, closeDatabaseConnections } from '../server/db/client';
import { leads, users, calls, tenantLeadKeys } from '../server/db/schema';
import { eq, sql } from 'drizzle-orm';

test('restricted RLS role denies no-context and cross-tenant reads/writes; pooled context resets', async () => {
  const [apex] = await db.select().from(users).where(eq(users.email, 'amit@telecrm.in'));
  const [zenith] = await db.select().from(users).where(eq(users.email, 'sameer@zenithedtech.in'));
  assert.ok(apex && zenith);
  try {
    await db.transaction(async tx => {
      await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_tenant_runtime'));
      assert.equal((await tx.select().from(leads)).length, 0);
    });
    await withTenantTransaction('tenant-apex', apex.id, async tx => {
      const rows = await tx.select().from(leads);
      assert.ok(rows.length > 0 && rows.every(r => r.tenantId === 'tenant-apex'));
      assert.equal((await db.select().from(leads).where(eq(leads.tenantId, 'tenant-zenith'))).length, 0);
      assert.equal((await tx.update(leads).set({ notes: 'must not persist' }).where(eq(leads.tenantId, 'tenant-zenith')).returning()).length, 0);
      const [role] = await tx.execute(sql`select current_user as role`);
      assert.equal((role as any).role, 'dialpulse_tenant_runtime');
    });
    await withTenantTransaction('tenant-zenith', zenith.id, async tx => {
      const rows = await tx.select().from(leads);
      assert.ok(rows.length > 0 && rows.every(r => r.tenantId === 'tenant-zenith'));
    });
    await db.transaction(async tx => {
      await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_tenant_runtime'));
      assert.equal((await tx.select().from(leads)).length, 0);
    });
    const id = randomUUID(), callId = randomUUID();
    const fixture = { id, tenantId: 'tenant-apex', name: 'Synthetic retained identity', phone: '9999999999', source: 'Test', stage: 'New', assignedRepId: apex.id, teamId: apex.teamId, createdDate: new Date().toISOString() };
    await assert.rejects(withTenantTransaction('tenant-zenith', zenith.id, async tx => { await tx.insert(leads).values(fixture); }));
    await assert.rejects(withTenantTransaction('tenant-apex', apex.id, async tx => { await tx.insert(leads).values(fixture); throw new Error('rollback'); }));
    assert.equal((await db.select().from(tenantLeadKeys).where(eq(tenantLeadKeys.id, id))).length, 0);
    await withTenantTransaction('tenant-apex', apex.id, async tx => {
      await tx.insert(leads).values(fixture);
      await tx.insert(calls).values({ id: callId, tenantId: 'tenant-apex', leadId: id, repId: apex.id, timestamp: new Date().toISOString(), duration: 0, outcome: 'Test', notes: 'Synthetic' });
      await tx.delete(leads).where(eq(leads.id, id));
    });
    assert.equal((await db.select().from(calls).where(eq(calls.id, callId))).length, 1);
    await assert.rejects(db.insert(calls).values({ id: randomUUID(), tenantId: 'tenant-zenith', leadId: id, repId: zenith.id, timestamp: new Date().toISOString(), duration: 0, outcome: 'Test', notes: 'Synthetic' }));
    await db.delete(calls).where(eq(calls.id, callId));
    await db.delete(tenantLeadKeys).where(eq(tenantLeadKeys.id, id));
  } finally { await closeDatabaseConnections(); }
});
