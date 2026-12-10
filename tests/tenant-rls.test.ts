import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db, withTenantTransaction, closeDatabaseConnections } from '../server/db/client';
import { leads, users, calls, tenantLeadKeys, loanProducts, loanProductPolicyRevisions } from '../server/db/schema';
import { eq, sql } from 'drizzle-orm';

test('restricted RLS role denies no-context and cross-tenant reads/writes; pooled context resets', async () => {
  const [apex] = await db.select().from(users).where(eq(users.email, 'amit@telecrm.in'));
  const [zenith] = await db.select().from(users).where(eq(users.email, 'sameer@zenithedtech.in'));
  assert.ok(apex && zenith);
  const lpId = 'lp-rls-' + randomUUID().slice(0, 8);
  const lpRevId = 'lprev-rls-' + randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  try {
    await db.transaction(async tx => {
      await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_tenant_runtime'));
      assert.equal((await tx.select().from(leads)).length, 0);
      assert.equal((await tx.select().from(loanProducts)).length, 0);
    });
    await withTenantTransaction('tenant-apex', apex.id, async tx => {
      const rows = await tx.select().from(leads);
      assert.ok(rows.length > 0 && rows.every(r => r.tenantId === 'tenant-apex'));
      assert.equal((await db.select().from(leads).where(eq(leads.tenantId, 'tenant-zenith'))).length, 0);
      assert.equal((await tx.update(leads).set({ notes: 'must not persist' }).where(eq(leads.tenantId, 'tenant-zenith')).returning()).length, 0);
      const [role] = await tx.execute(sql`select current_user as role`);
      assert.equal((role as any).role, 'dialpulse_tenant_runtime');

      // Insert a loan product + policy revision under tenant-apex RLS scope
      await tx.insert(loanProducts).values({
        id: lpId,
        tenantId: 'tenant-apex',
        code: 'RLS_' + lpId.slice(-6).toUpperCase(),
        name: 'RLS Isolation Test Product',
        category: 'car_loan',
        description: '',
        status: 'inactive',
        currency: 'INR',
        minAmountMinor: 10000000,
        maxAmountMinor: 50000000,
        minTenureMonths: 12,
        maxTenureMonths: 60,
        interestRateType: 'unconfigured',
        applicableCustomerCategories: [],
        currentRevisionNumber: 1,
        currentRevisionId: lpRevId,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: apex.id,
        updatedBy: apex.id,
      });
      await tx.insert(loanProductPolicyRevisions).values({
        id: lpRevId,
        tenantId: 'tenant-apex',
        productId: lpId,
        revisionNumber: 1,
        status: 'active',
        changeSummary: 'RLS fixture',
        currency: 'INR',
        minAmountMinor: 10000000,
        maxAmountMinor: 50000000,
        minTenureMonths: 12,
        maxTenureMonths: 60,
        interestRateType: 'unconfigured',
        applicableCustomerCategories: [],
        createdAt: now,
        createdBy: apex.id,
      });
    });
    await withTenantTransaction('tenant-zenith', zenith.id, async tx => {
      const rows = await tx.select().from(leads);
      assert.ok(rows.length > 0 && rows.every(r => r.tenantId === 'tenant-zenith'));
      // Zenith must never see or modify Apex loan products or policy revisions under RLS
      assert.equal((await tx.select().from(loanProducts).where(eq(loanProducts.id, lpId))).length, 0);
      assert.equal((await tx.select().from(loanProductPolicyRevisions).where(eq(loanProductPolicyRevisions.id, lpRevId))).length, 0);
      assert.equal((await tx.update(loanProducts).set({ name: 'Cross-tenant tamper' }).where(eq(loanProducts.id, lpId)).returning()).length, 0);
    });
    await db.transaction(async tx => {
      await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_tenant_runtime'));
      assert.equal((await tx.select().from(leads)).length, 0);
      assert.equal((await tx.select().from(loanProducts)).length, 0);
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
  } finally {
    await db.delete(loanProducts).where(eq(loanProducts.id, lpId)).catch(() => {});
    await closeDatabaseConnections();
  }
});
