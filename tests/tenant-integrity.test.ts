import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db, closeDatabaseConnections } from '../server/db/client';
import { users, teams, leads } from '../server/db/schema';
import { eq } from 'drizzle-orm';

test('database rejects cross-tenant assignments, missing tenant and mismatched teams', async () => {
  const id = randomUUID();
  try {
    const [rep] = await db.select().from(users).where(eq(users.email, 'amit@telecrm.in')).limit(1);
    const [foreign] = await db.select().from(users).where(eq(users.email, 'sameer@zenithedtech.in')).limit(1);
    assert.ok(rep && foreign);
    const base = { id, tenantId: 'tenant-apex', name: 'Synthetic integrity fixture', phone: '9999999999', source: 'Test', stage: 'New', assignedRepId: rep.id, teamId: 'team-mumbai', createdDate: new Date().toISOString() };
    await assert.rejects(db.insert(leads).values({ ...base, assignedRepId: foreign.id }));
    await assert.rejects(db.insert(leads).values({ ...base, teamId: 'team-zenith-bengaluru' }));
    await assert.rejects(db.insert(leads).values({ ...base, tenantId: null }));
    await assert.rejects(db.insert(teams).values({ id, name: 'Synthetic', location: 'Test', tenantId: 'missing-' + id }));
    await assert.rejects(db.insert(users).values({ id, name: 'Synthetic', email: id + '@example.test', role: 'tl', tenantId: 'tenant-apex', teamId: 'team-zenith-bengaluru' }));
    await db.insert(leads).values(base);
    await assert.rejects(db.update(leads).set({ tenantId: 'tenant-zenith' }).where(eq(leads.id, id)));
  } finally {
    await db.delete(leads).where(eq(leads.id, id));
    await db.delete(users).where(eq(users.id, id));
    await db.delete(teams).where(eq(teams.id, id));
    await closeDatabaseConnections();
  }
});
